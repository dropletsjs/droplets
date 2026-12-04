/**
 * The wire form of what a droplet sends the browser (the fragment's data
 * payload, `_data`, an action's answer), shared by the server's encoder and
 * the browser's decoder: plain JSON, each transported value in its encoded
 * form at its spot, and `transported` on the envelope listing where they
 * are, inner values first. Without one, a payload is plain JSON as it was.
 *
 * @module
 */

/** An object key, or an array index. */
export type PathSegment = string | number;

/** Where a transported value is, from the envelope's root, and the name of its transport. */
export type TransportedEntry = [path: PathSegment[], name: string];

/**
 * A settled promise's value in its wire form: its full id, the JSON tree and
 * where its transported values are, relative to that tree. The envelope
 * puts it at `settled[id]`, its table rooted at `["settled", id]`.
 */
export type SettledValue = { id: string; value: unknown; transported: TransportedEntry[] };

/**
 * A value as it travels: the JSON tree, where its transported values are,
 * relative to it, and its promises' values (absent without one).
 */
export type Encoded = { value: unknown; transported: TransportedEntry[]; settled?: SettledValue[] | undefined };

/** The envelope's key that lists the transported values. */
export const TRANSPORTED_KEY = "transported";

/** The envelope's key that holds its promises' values, by promise id. */
export const SETTLED_KEY = "settled";

/** The one key of the object that stands in a promise's place: `{ "$$DROPLET_JS_PROMISE$$": "<id>" }`. */
export const PROMISE_MARKER = "$$DROPLET_JS_PROMISE$$";

/** The envelope's key that names the render its promises belong to. */
export const RENDER_KEY = "render";

export type RecordKeyInput = { element: string; build: string; droplet: string; render: string };

/**
 * The key of a render's promises: `<element-name>:<build-hash>:<droplet-id>:<render-id>`.
 * A promise's id is that key, `:`, and its number in the render.
 */
export function recordKey({ element, build, droplet, render }: RecordKeyInput): string {
  return `${element}:${build}:${droplet}:${render}`;
}

const PROMISE_ID = Symbol.for("droplets.promise-id");

/** The id `settle()` gave a promise on the server; `undefined` for one it did not. */
export function promiseIdOf(promise: object): string | undefined {
  const id: unknown = Object.hasOwn(promise, PROMISE_ID) ? (promise as Record<symbol, unknown>)[PROMISE_ID] : undefined;
  return typeof id === "string" ? id : undefined;
}

/** The built-in transports, by the name the wire carries. */
// `undefined` is a promise's value only: `settled[id]` holds `null` for it.
export const BUILTIN_TRANSPORTS = ["Date", "Map", "Set", "URL", "BigInt", "Promise", "undefined"] as const;

export type BuiltinTransport = (typeof BUILTIN_TRANSPORTS)[number];

/** Path segments a decoder never walks or writes: the keys of `Object.prototype`'s plumbing. */
export const FORBIDDEN_SEGMENTS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** Deeper than this, a value is no payload: refused, never walked. */
export const MAX_PAYLOAD_DEPTH = 64;

const SETTLED = Symbol.for("droplets.settled-promise");

/** A fulfilled promise that says so, as React's `use()` reads it: `status` and `value`. */
export type SettledPromise<T = unknown> = Promise<T> & { status: "fulfilled"; value: T };

type MarkFulfilledInput = { promise: Promise<unknown>; value: unknown; id?: string | undefined };

/**
 * Marks `promise`, fulfilled with `value`: `status` and `value` for whoever
 * reads it synchronously (`use()` of React and Preact), and a brand the
 * encoder and `settle()` know it by, through `Symbol.for` so every bundle's
 * copy of this module agrees.
 */
export function markFulfilled({ promise, value, id }: MarkFulfilledInput): SettledPromise {
  Object.assign(promise, { status: "fulfilled", value });
  Object.defineProperty(promise, SETTLED, { value: true });
  if (id !== undefined) Object.defineProperty(promise, PROMISE_ID, { value: id });
  return promise as SettledPromise;
}

/** Whether `value` is a promise `markFulfilled` marked. */
export function isSettledPromise(value: unknown): value is SettledPromise {
  return typeof value === "object" && value !== null && Object.hasOwn(value, SETTLED);
}
