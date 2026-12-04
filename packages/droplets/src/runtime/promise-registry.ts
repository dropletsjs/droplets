/**
 * `globalThis.__DROPLETS_JS__`: the page's registry of the promises the
 * droplets' payloads carry, created by `/index.js`. One record per render,
 * keyed `<element-name>:<build-hash>:<droplet-id>:<render-id>`, holding its
 * promises by their id in the payload. `/index.js`
 * computes the key once per read from the element's tag name and the
 * fragment's attributes; a payload's promise comes settled and is its
 * record's entry once decoded. The same prerendered fragment embedded twice
 * has one key, so both elements read the same entries. `/stream` will plug in here:
 * its later lines resolve a record's entries by key and promise id.
 *
 * @module
 */
import { markFulfilled } from "./payload-wire.ts";

export { recordKey } from "./payload-wire.ts";

/** A promise and what settles it; the first settlement wins. */
export type Deferred = { promise: Promise<unknown>; resolve(value: unknown): void; reject(reason: unknown): void };

type PromiseRecord = { entries: Map<string, Deferred>; users: number };

/**
 * What `globalThis.__DROPLETS_JS__` holds: the records by key, and the lines
 * a host pushed (before `/index.js` loaded, into an array at that name, or
 * after, through `push`), kept as they came: no line is read yet.
 */
export type DropletsRegistry = {
  readonly records: Map<string, PromiseRecord>;
  readonly queue: unknown[];
  push(...lines: unknown[]): number;
};

const REGISTRY = Symbol.for("droplets.registry");

type Branded = DropletsRegistry & { [REGISTRY]: true };

function isRegistry(value: unknown): value is Branded {
  return typeof value === "object" && value !== null && Object.hasOwn(value, REGISTRY);
}

type Installed = { registry: DropletsRegistry; replaced: boolean };

function install(): Installed {
  const global = globalThis as { __DROPLETS_JS__?: unknown };
  const current = global.__DROPLETS_JS__;
  if (isRegistry(current)) return { registry: current, replaced: false };
  const queue: unknown[] = Array.isArray(current) ? Array.from(current) : [];
  const registry: DropletsRegistry = { records: new Map(), queue, push: (...lines) => queue.push(...lines) };
  Object.defineProperty(registry, REGISTRY, { value: true });
  global.__DROPLETS_JS__ = registry;
  return { registry, replaced: current !== undefined && !Array.isArray(current) };
}

/** The page's registry, created on first use; every droplets entry on the page shares it. */
export function dropletsRegistry(): DropletsRegistry {
  return install().registry;
}

/** Installs the registry; `replaced` when the name held something that was neither a host's array nor a registry. */
export function installRegistry(): { replaced: boolean } {
  return { replaced: install().replaced };
}

function createDeferred(): Deferred {
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();
  let settled = false;
  return {
    promise,
    resolve(value) {
      if (settled) return;
      settled = true;
      markFulfilled({ promise, value });
      resolve(value);
    },
    reject(reason) {
      if (settled) return;
      settled = true;
      Object.assign(promise, { status: "rejected", reason });
      reject(reason);
    },
  };
}

type RecordOfInput = { key: string };

function recordOf({ key }: RecordOfInput): PromiseRecord {
  const { records } = dropletsRegistry();
  let record = records.get(key);
  if (!record) {
    record = { entries: new Map(), users: 0 };
    records.set(key, record);
  }
  return record;
}

export type DeferredInput = { key: string; id: string };

/** The entry `id` of the record `key`, created when it is not there yet. */
export function deferred({ key, id }: DeferredInput): Deferred {
  const { entries } = recordOf({ key });
  let entry = entries.get(id);
  if (!entry) {
    entry = createDeferred();
    entries.set(id, entry);
  }
  return entry;
}

export type HoldRecordInput = { key: string };

/** One more element reads the record `key`. */
export function holdRecord({ key }: HoldRecordInput): void {
  recordOf({ key }).users += 1;
}

export type ReleaseRecordInput = { key: string };

/** One element less reads the record `key`; the last one drops it. Its promises stay wherever they are held. */
export function releaseRecord({ key }: ReleaseRecordInput): void {
  const { records } = dropletsRegistry();
  const record = records.get(key);
  if (!record) return;
  record.users -= 1;
  if (record.users <= 0) records.delete(key);
}
