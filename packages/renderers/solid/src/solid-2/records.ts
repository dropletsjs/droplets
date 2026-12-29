/**
 * A Solid 2 render's hydration records: what its async computations and
 * boundaries settled to on the server, by hydration key, for the browser's
 * `hydrate()` to read instead of running them again. Solid would print them
 * as an inline script; here they are plain data, in the droplet's payload.
 */
import type { SolidHydrationState } from "../client-setup.ts";

/** An error travels as its message alone. `value` is absent when it is `undefined`. */
export type HydrationRecord = [key: string, kind: "value" | "promise" | "error" | "rejected", value?: unknown];

type SettledPromise = Promise<unknown> & { s: 1 | 2; v: unknown };
type SettleInput = { promise: Promise<unknown>; status: SettledPromise["s"]; value: unknown };

/** Marked as Solid's own script marks one: it reads `v` at once and never awaits. */
function settled({ promise, status, value }: SettleInput): SettledPromise {
  return Object.assign(promise, { s: status, v: value });
}

type RevivedInput = { kind: unknown; value: unknown };

function revived({ kind, value }: RevivedInput): unknown {
  if (kind === "promise") return settled({ promise: Promise.resolve(value), status: 1, value });
  if (kind !== "error" && kind !== "rejected") return value;
  const error = new Error(String(value));
  if (kind === "error") return error;
  const promise = Promise.reject(error);
  promise.catch(() => {});
  return settled({ promise, status: 2, value: error });
}

type WithRecordsInput<T> = { state: SolidHydrationState; records: unknown; hydrate: () => T };

/** Runs `hydrate` with the droplet's records where Solid looks for them, and takes them out after. */
export function withRecords<T>({ state, records, hydrate }: WithRecordsInput<T>): T {
  const written: string[] = [];
  try {
    for (const record of Array.isArray(records) ? records : []) {
      if (!Array.isArray(record) || typeof record[0] !== "string") continue;
      const [key, kind, value] = record as [string, unknown, unknown];
      // Defined, not assigned: `__proto__` is a key like any other.
      Object.defineProperty(state.r, key, { value: revived({ kind, value }), configurable: true, enumerable: true, writable: true });
      written.push(key);
    }
    return hydrate();
  } finally {
    for (const key of written) delete state.r[key];
  }
}
