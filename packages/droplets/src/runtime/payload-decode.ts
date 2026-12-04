/**
 * The browser side of the payload contract: an envelope's `transported`
 * table turned back into the values it lists, over the tree `JSON.parse`
 * made of a payload this page's own server sent. Only the browser decodes;
 * no server module imports this one.
 *
 * @module
 */
import {
  FORBIDDEN_SEGMENTS,
  MAX_PAYLOAD_DEPTH,
  PROMISE_MARKER,
  type PathSegment,
  RENDER_KEY,
  recordKey,
  SETTLED_KEY,
  TRANSPORTED_KEY,
} from "./payload-wire.ts";
import { deferred } from "./promise-registry.ts";

/** Turns a transported value's JSON form back into the value; throws when the form is not its own. */
export type PayloadDecoder = (json: unknown) => unknown;

/** The envelope keys a transported value may sit under. */
const PAYLOAD_KEYS: ReadonlySet<string> = new Set(["data", "server", "form", SETTLED_KEY]);

const PROMISE_NUMBER = /^(?:0|[1-9]\d{0,8})$/;

const RENDER_ID = /^[A-Za-z0-9_-]{16}$/;

const INTEGER = /^-?(?:0|[1-9]\d*)$/;

/** Thrown for an envelope whose table cannot be applied: the whole payload is unreadable. */
export class PayloadDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadDecodeError";
  }
}

function fail(message: string): never {
  throw new PayloadDecodeError(message);
}

/** The built-in decoders, by the name the wire carries. */
export const BUILTIN_DECODERS: ReadonlyMap<string, PayloadDecoder> = new Map<string, PayloadDecoder>([
  [
    "Date",
    (json) => {
      const date = typeof json === "string" ? new Date(json) : null;
      return date && !Number.isNaN(date.getTime()) ? date : fail("a Date that is not an ISO string");
    },
  ],
  [
    "Map",
    (json) =>
      Array.isArray(json) && json.every((entry) => Array.isArray(entry) && entry.length === 2)
        ? new Map(json as Array<[unknown, unknown]>)
        : fail("a Map that is not a list of pairs"),
  ],
  ["Set", (json) => (Array.isArray(json) ? new Set(json) : fail("a Set that is not a list"))],
  [
    "URL",
    (json) => {
      if (typeof json !== "string") return fail("a URL that is not a string");
      try {
        return new URL(json);
      } catch {
        return fail("a URL that does not parse");
      }
    },
  ],
  ["BigInt", (json) => (typeof json === "string" && INTEGER.test(json) ? BigInt(json) : fail("a BigInt that is not an integer"))],
  ["undefined", (json) => (json === null ? undefined : fail("an undefined that is not null"))],
]);

type PromiseIdInput = { value: unknown; key: string };

/** `value` when it is a promise id of the record `key`: the key, `:`, and a decimal number. */
function promiseId({ value, key }: PromiseIdInput): string {
  if (typeof value !== "string") return fail("a promise id that is not a string");
  if (!value.startsWith(`${key}:`)) return fail("a promise id of another element or render");
  return PROMISE_NUMBER.test(value.slice(key.length + 1)) ? value : fail("a promise id without its number");
}

type MarkerIdInput = { json: unknown; key: string };

/** The id of a promise's place: exactly `{ "$$DROPLET_JS_PROMISE$$": "<id>" }`, nothing else. */
function markerId({ json, key }: MarkerIdInput): string {
  if (!isObject(json) || Object.getPrototypeOf(json) !== Object.prototype) return fail("a promise marker that is not an object");
  const keys = Object.keys(json);
  if (keys.length !== 1 || keys[0] !== PROMISE_MARKER) return fail("a promise marker with other keys");
  return promiseId({ value: json[PROMISE_MARKER], key });
}

export type PayloadRecordKeyInput = {
  envelope: Record<string, unknown>;
  element: string;
  build: string;
  droplet: string;
  /** The render id of the fragment's markup (`data-droplet-render`), which the payload's must equal. */
  render?: string | undefined;
  /** For a payload without promises, which names no render. */
  fresh: () => string;
};

/**
 * The record key a payload's promises belong to: this element's tag name,
 * build and droplet with the render the payload names (`render`), which must
 * be the markup's own when it has one. A payload without `render` gets a
 * fresh one. Throws `PayloadDecodeError` for a `render` that is no render
 * id, or another than the markup's.
 */
export function payloadRecordKey({ envelope, element, build, droplet, render, fresh }: PayloadRecordKeyInput): string {
  if (!Object.hasOwn(envelope, RENDER_KEY)) return recordKey({ element, build, droplet, render: fresh() });
  const named = envelope[RENDER_KEY];
  if (typeof named !== "string" || !RENDER_ID.test(named)) return fail("a render that is not a render id");
  if (render !== undefined && named !== render) return fail("a render other than the markup's");
  return recordKey({ element, build, droplet, render: named });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ChildInput = { container: unknown; segment: unknown };

/** The container and key of one step: own keys of plain objects, in-range indices of arrays, nothing else. */
function step({ container, segment }: ChildInput): { container: Record<string, unknown> | unknown[]; key: PathSegment } {
  if (Array.isArray(container)) {
    if (typeof segment !== "number" || !Number.isInteger(segment) || segment < 0 || segment >= container.length) {
      return fail("a path index out of range");
    }
    return { container, key: segment };
  }
  if (isObject(container)) {
    const proto: unknown = Object.getPrototypeOf(container);
    if (proto !== Object.prototype && proto !== null) return fail("a path through a value already decoded");
    if (typeof segment !== "string" || FORBIDDEN_SEGMENTS.has(segment) || !Object.hasOwn(container, segment)) {
      return fail("a path key the payload does not have");
    }
    return { container, key: segment };
  }
  return fail("a path through a value that is not an object or an array");
}

export type DecodePayloadInput = {
  envelope: Record<string, unknown>;
  /** By name; a name the payload carries reaches a decoder only through this `Map`. */
  decoders?: ReadonlyMap<string, PayloadDecoder>;
  /** The registry record its promises are entries of; without one, a payload with a promise is unreadable. */
  key?: string | undefined;
};

/**
 * The envelope with every value its `transported` table lists decoded in
 * place, in the table's order (inner values first), over `data`, `server`,
 * `form` and the promises' values under `settled` alike; each promise's
 * marker becomes the entry of record `key`, which its value under
 * `settled` then resolves through `settlePromise`. Both keys are taken off.
 * The envelope comes as `JSON.parse` made it and is changed. Throws
 * `PayloadDecodeError` for a table that is not a list of `[path, name]`, a
 * path that leaves the payload's own keys and indices, a name no decoder
 * has, a value its decoder refuses, a promise marker that is not exactly
 * `{ "$$DROPLET_JS_PROMISE$$": "<id>" }`, an id that is not `key`, `:` and a
 * number, or a promise without its value under `settled` (or the other way
 * round): the payload is then unreadable. `render` is taken off too.
 */
export function decodePayload({ envelope, decoders = BUILTIN_DECODERS, key }: DecodePayloadInput): Record<string, unknown> {
  const hasTable = Object.hasOwn(envelope, TRANSPORTED_KEY);
  const hasSettled = Object.hasOwn(envelope, SETTLED_KEY);
  if (!hasTable && !hasSettled) return envelope;
  const table = envelope[TRANSPORTED_KEY];
  delete envelope[TRANSPORTED_KEY];
  delete envelope[RENDER_KEY];
  if (hasSettled) {
    const raw = envelope[SETTLED_KEY];
    if (!isObject(raw) || Object.getPrototypeOf(raw) !== Object.prototype) fail("settled is not an object");
  }
  const places = new Set<string>();
  const all =
    key === undefined
      ? decoders
      : new Map(decoders).set("Promise", (json) => {
          // The same promise in two places is one id: one promise in both.
          const id = markerId({ json, key });
          places.add(id);
          return deferred({ key, id }).promise;
        });
  if (hasTable) applyTable({ root: envelope, table, decoders: all });
  const settled = envelope[SETTLED_KEY] as Record<string, unknown> | undefined;
  delete envelope[SETTLED_KEY];
  if (!hasSettled || settled === undefined) {
    if (places.size > 0) fail("a promise with no settled value");
    return envelope;
  }
  if (key === undefined) return fail("settled promises with no registry record to keep them");
  const values: Record<string, unknown> = Object.create(null);
  for (const id of Object.keys(settled)) {
    if (!places.has(promiseId({ value: id, key }))) fail("a settled value without its promise");
    values[id] = settled[id];
  }
  if (Object.keys(values).length !== places.size) fail("a promise without its settled value");
  for (const id of Object.keys(values)) settlePromise({ key, id, value: values[id] });
  return envelope;
}

export type SettlePromiseInput = { key: string; id: string; value: unknown };

/**
 * Resolves the entry `id` of record `key` with `value`, already decoded:
 * what a payload's `settled` values go through, and what `/stream`'s later
 * lines will.
 */
export function settlePromise({ key, id, value }: SettlePromiseInput): void {
  deferred({ key, id }).resolve(value);
}

type ApplyTableInput = {
  root: Record<string, unknown>;
  table: unknown;
  decoders: ReadonlyMap<string, PayloadDecoder>;
};

function applyTable({ root, table, decoders }: ApplyTableInput): void {
  if (!Array.isArray(table)) fail("transported is not a list");
  for (const entry of table) {
    if (!Array.isArray(entry) || entry.length !== 2) fail("an entry that is not [path, name]");
    const [path, name] = entry as [unknown, unknown];
    if (!Array.isArray(path) || path.length === 0 || path.length > MAX_PAYLOAD_DEPTH + 3) fail("a path that is not a list");
    if (typeof name !== "string") fail("a name that is not a string");
    const decoder = decoders.get(name);
    if (!decoder) fail(`no transport named ${JSON.stringify(name.slice(0, 100))}`);
    const [first] = path as unknown[];
    if (typeof first !== "string" || !PAYLOAD_KEYS.has(first)) fail("a path outside data, server, form and settled");
    if (first === SETTLED_KEY && path.length < 2) fail("a path to settled itself");
    let container: unknown = root;
    for (let index = 0; index < path.length - 1; index += 1) {
      const at = step({ container, segment: path[index] });
      container = (at.container as Record<PathSegment, unknown>)[at.key];
    }
    const at = step({ container, segment: path[path.length - 1] });
    const value = decoder((at.container as Record<PathSegment, unknown>)[at.key]);
    Object.defineProperty(at.container, at.key, { value, writable: true, enumerable: true, configurable: true });
  }
}
