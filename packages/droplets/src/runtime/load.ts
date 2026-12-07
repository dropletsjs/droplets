/**
 * The load and `handleError` contracts of a droplet, and what the component
 * gets out of them, shared by the server and the browser: no Node APIs, no
 * engine code.
 */

import { dropletsError, formatMessage } from "../errors/format.ts";
import {
  type ERROR_PAGE_MISSING,
  HANDLE_ERROR_RESULT_INVALID,
  type HANDLE_ERROR_THREW,
  LOAD_RESULT_NOT_OBJECT,
  LOAD_RETURNED_RESPONSE,
} from "../errors/runtime.ts";
import { isSettledPromise, MAX_PAYLOAD_DEPTH, markFulfilled } from "./payload-wire.ts";

/**
 * The props of a droplet component: `data` from the loads, and `children`,
 * whatever the renderer uses to render the children marker in light DOM (a
 * Svelte snippet, a Vue component, a React node…). The element moves the
 * host's `<div data-droplet-slot>` container into the marker; it stays empty
 * when the host has none. Renderer packages export a
 * version with `Children` filled in, e.g. `DropletProps` from
 * `@dropletsjs/renderer-svelte` types `children` as a `Snippet`.
 *
 * `form` is the result of the form action the request ran: the data it
 * returned, or the data of its `fail()`; it is absent when none ran.
 *
 * `data` is the value the server rendered with when the component hydrates,
 * and a promise of it when it mounts in the browser (client-only, refreshed,
 * re-mounted): the component waits as its framework lets it. A rejection
 * that reaches rendering shows `+error.*`; one the component handles is its
 * own.
 */
export type DropletProps<Data = unknown, Children = unknown, Form = unknown> = {
  data: Data | Promise<Data>;
  /** After a form action, what it returned or `fail()`ed with; absent otherwise. */
  form?: Form;
  children?: Children;
};

/** The props of an error page: the error out of `handleError`, and the same `children`. */
export type DropletErrorProps<Err = unknown, Children = unknown> = { error: Err; children?: Children };

/**
 * What `+error.*` receives when a load failed with nothing to say: a
 * `throw undefined`, or no `handleError` to turn the error into something.
 * An `Error` subclass: `+error.*` reads its name and message like any error's.
 */
export class DropletRenderError extends Error {
  constructor(message = "Internal Error") {
    super(message);
    this.name = "DropletRenderError";
  }
}

const UNHANDLED = Symbol.for("droplets.unhandled");

type UnhandledDropletErrorInput = {
  droplet: string;
  message: typeof ERROR_PAGE_MISSING | typeof HANDLE_ERROR_THREW;
  file?: string | undefined;
  cause: unknown;
};

/**
 * A failure the droplet cannot show: it has no error page, or its
 * `handleError` threw. The server answers it as any unexpected error,
 * through `handleError` in `hooks.server.ts`. An `Error` subclass, recognised
 * by its brand across bundles.
 */
export class UnhandledDropletError extends Error {
  readonly [UNHANDLED] = true;

  readonly code: string;
  /** What went wrong, unformatted: the request's log line names it. */
  readonly reason: string;

  constructor({ droplet, message, file, cause }: UnhandledDropletErrorInput) {
    super(formatMessage({ message, droplet, file }), { cause });
    this.name = "UnhandledDropletError";
    this.code = message.code;
    this.reason = message.what;
  }
}

/** Checked by brand: the server bundle and the framework may hold separate copies. */
export function isUnhandled(value: unknown): value is UnhandledDropletError {
  return typeof value === "object" && value !== null && UNHANDLED in value;
}

/**
 * A load returns a plain object, or nothing. A `Response` (`json()`,
 * `text()`) belongs in `+server.ts`; anything else cannot be serialized for
 * the browser.
 */
export function checkLoadResult(droplet: string, file: string, value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (typeof Response !== "undefined" && value instanceof Response) {
    throw dropletsError({ message: LOAD_RETURNED_RESPONSE, droplet, file });
  }
  const proto = typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  if (proto !== Object.prototype && proto !== null) {
    throw dropletsError({ message: LOAD_RESULT_NOT_OBJECT, droplet, file });
  }
  return value;
}

export type SettleInput = {
  value: unknown;
  /**
   * Rejects to stop waiting: every promise races it. On the server, the
   * render's deadline; none in the browser and the prerender.
   */
  lever?: Promise<never> | undefined;
  /** On the server: what names each promise of one render. */
  stamp?: PromiseStamp | undefined;
};

/**
 * One render's promise naming: each promise `settle()` meets gets
 * `<prefix>:<n>`, `prefix` the render's record key, `n` counted from 0
 * across every `settle()` of the render; the same promise met again keeps
 * its id.
 */
export type PromiseStamp = { prefix: string; next: number; seen: WeakMap<object, Promise<{ value: unknown }>> };

export type CreateStampInput = { prefix: string };

export function createStamp({ prefix }: CreateStampInput): PromiseStamp {
  return { prefix, next: 0, seen: new WeakMap() };
}

/**
 * A load's result with its promises settled, at any depth of plain objects
 * and arrays (class instances, `Map` and `Set` are not walked, as the
 * encoder does not walk them for promises), in parallel. Each promise stays
 * a promise in the result: one of our own, raced against `lever`, fulfilled
 * with its value settled the same way and marked (`status`, `value`), so a
 * component reads it at once, on the server and at hydrate alike. A
 * rejection anywhere rejects the whole, as a load that threw. The value is
 * returned as it is when it holds no promise; otherwise the plain objects
 * and arrays on the way to one are copies. Own enumerable string keys
 * only; a value is a promise when it has a `then`; promises this function
 * (or the browser's decoder) marked are kept as they are.
 */
export async function settle({ value, lever, stamp }: SettleInput): Promise<unknown> {
  const resolved: unknown = await value;
  if (!hasPromise({ node: resolved, depth: 0, ancestors: new Set() })) return resolved;
  return (await settleNode({ node: resolved, lever, stamp, depth: 0, ancestors: new Set() })).value;
}

type Walk = { node: unknown; depth: number; ancestors: ReadonlySet<object> };

type IsPromiseLikeInput = { value: unknown };

function isPromiseLike({ value }: IsPromiseLikeInput): boolean {
  return (
    (typeof value === "object" || typeof value === "function") && value !== null && typeof (value as { then?: unknown }).then === "function"
  );
}

/** The own keys `settle` walks of `node`, or `null` when it is no plain object or array, too deep or a cycle (the encoder refuses those). */
function walkedKeys({ node, depth, ancestors }: Walk): Array<string | number> | null {
  if (typeof node !== "object" || node === null || depth > MAX_PAYLOAD_DEPTH || ancestors.has(node)) return null;
  const proto: unknown = Object.getPrototypeOf(node);
  if (proto === Array.prototype) {
    const items = node as unknown[];
    const keys: number[] = [];
    for (let index = 0; index < items.length; index += 1) if (index in items) keys.push(index);
    return keys;
  }
  return proto === Object.prototype || proto === null ? Object.keys(node) : null;
}

function hasPromise({ node, depth, ancestors }: Walk): boolean {
  if (isPromiseLike({ value: node })) return !isSettledPromise(node);
  const keys = walkedKeys({ node, depth, ancestors });
  if (!keys) return false;
  const inner = new Set(ancestors).add(node as object);
  const record = node as Record<string | number, unknown>;
  return keys.some((key) => hasPromise({ node: record[key], depth: depth + 1, ancestors: inner }));
}

type SettleNodeInput = Walk & { lever: Promise<never> | undefined; stamp: PromiseStamp | undefined };

/** Boxed: an async function would adopt a promise it returned, and the promise must stay one. */
type Settled = { value: unknown };

function settleNode({ node, lever, stamp, depth, ancestors }: SettleNodeInput): Promise<Settled> {
  if (isSettledPromise(node)) return Promise.resolve({ value: node });
  if (isPromiseLike({ value: node })) {
    const known = stamp?.seen.get(node as object);
    if (known) return known;
    // Named as it is met, so the numbering follows the walk.
    const id = stamp ? `${stamp.prefix}:${stamp.next++}` : undefined;
    // Our own promise: what `/stream` will settle later instead of awaiting.
    const ours = Promise.race(lever ? [node as PromiseLike<unknown>, lever] : [node as PromiseLike<unknown>])
      .then((resolved) => settleNode({ node: resolved, lever, stamp, depth: depth + 1, ancestors }))
      .then((settled) => settled.value);
    const result = ours.then((value) => ({ value: markFulfilled({ promise: ours, value, id }) }));
    stamp?.seen.set(node as object, result);
    return result;
  }
  return settleTree({ node, lever, stamp, depth, ancestors });
}

async function settleTree({ node, lever, stamp, depth, ancestors }: SettleNodeInput): Promise<Settled> {
  const keys = walkedKeys({ node, depth, ancestors });
  if (!keys) return { value: node };
  const inner = new Set(ancestors).add(node as object);
  const record = node as Record<string | number, unknown>;
  // Every branch to the end, so none rejects later with nobody listening;
  // then the first rejection as it was thrown (`error()` stays an answer).
  const results = await Promise.allSettled(
    keys.map((key) => settleNode({ node: record[key], lever, stamp, depth: depth + 1, ancestors: inner })),
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
  const values = results.map((result) => (result as PromiseFulfilledResult<Settled>).value.value);
  if (values.every((value, index) => value === record[keys[index] as string | number])) return { value: node };
  const copy = (Array.isArray(node) ? node.slice() : Object.create(Object.getPrototypeOf(node))) as Record<string | number, unknown>;
  keys.forEach((key, index) => {
    // Defined, not assigned: an own `__proto__` key stays a key.
    Object.defineProperty(copy, key, { value: values[index], writable: true, enumerable: true, configurable: true });
  });
  // Carried over so the encoder sees them and refuses.
  const symbols = node as Record<symbol, unknown>;
  for (const key of Object.getOwnPropertySymbols(symbols)) {
    if (!Object.prototype.propertyIsEnumerable.call(symbols, key)) continue;
    Object.defineProperty(copy, key, { value: symbols[key], writable: true, enumerable: true, configurable: true });
  }
  return { value: copy };
}

export type HandleDropletErrorFn = (input: { error: unknown }) => unknown;

/**
 * One link of the `handleError` chain. Without a `handleError` the error
 * passes through, as `({ error = new DropletRenderError() }) => ({ error })`.
 */
export async function runHandleError(droplet: string, file: string, handleError: unknown, error: unknown): Promise<unknown> {
  if (typeof handleError !== "function") return error ?? new DropletRenderError();
  const result: unknown = await (handleError as HandleDropletErrorFn)({ error });
  if (typeof result !== "object" || result === null || !("error" in result)) {
    throw dropletsError({ message: HANDLE_ERROR_RESULT_INVALID, droplet, file });
  }
  return (result as { error: unknown }).error;
}

/**
 * The error as it leaves the server, inlined or as `_data`: JSON, with
 * `Error` instances reduced to their name and message. The server renders
 * `+error.*` from the same value, so hydration sees what SSR saw.
 * Never `undefined`, so the envelope keeps its `error` key.
 */
export function toWireError(error: unknown): unknown {
  const json = JSON.stringify(error, (_key, value: unknown) =>
    value instanceof Error ? { name: value.name, message: value.message } : value,
  );
  return json === undefined ? null : JSON.parse(json);
}
