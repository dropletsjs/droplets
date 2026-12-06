// Records are per render, not per element: a prerendered fragment embedded twice shares its entries.
import { markFulfilled } from "./payload-wire.ts";

export { recordKey } from "./payload-wire.ts";

export type Deferred = { promise: Promise<unknown>; resolve(value: unknown): void; reject(reason: unknown): void };

type PromiseRecord = { entries: Map<string, Deferred>; users: number };

// `queue` keeps the lines a host pushed as they came: nothing reads them yet.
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

export function dropletsRegistry(): DropletsRegistry {
  return install().registry;
}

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

export function holdRecord({ key }: HoldRecordInput): void {
  recordOf({ key }).users += 1;
}

export type ReleaseRecordInput = { key: string };

export function releaseRecord({ key }: ReleaseRecordInput): void {
  const { records } = dropletsRegistry();
  const record = records.get(key);
  if (!record) return;
  record.users -= 1;
  if (record.users <= 0) records.delete(key);
}
