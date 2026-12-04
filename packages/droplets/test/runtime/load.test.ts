import { describe, expect, it } from "vitest";
import { settle } from "../../src/runtime/load.ts";
import { isSettledPromise } from "../../src/runtime/payload-wire.ts";

type Marked = Promise<unknown> & { status?: unknown; value?: unknown };

describe("settle", () => {
  it("keeps promises as promises at any depth, settled and marked as use() reads them", async () => {
    const result = (await settle({
      value: Promise.resolve({ a: 1, b: Promise.resolve(2), c: { nested: Promise.resolve("deep"), list: [Promise.resolve("x")] } }),
    })) as { a: number; b: Marked; c: { nested: Marked; list: Marked[] } };
    expect(result.a).toBe(1);
    for (const [promise, value] of [
      [result.b, 2],
      [result.c.nested, "deep"],
      [result.c.list[0], "x"],
    ] as const) {
      expect(promise).toBeInstanceOf(Promise);
      expect(isSettledPromise(promise)).toBe(true);
      expect(promise?.status).toBe("fulfilled");
      expect(promise?.value).toBe(value);
      expect(await promise).toBe(value);
    }
  });

  it("settles what a promise resolves to, as deep", async () => {
    const result = (await settle({ value: { outer: Promise.resolve({ inner: Promise.resolve(7) }) } })) as { outer: Marked };
    const outer = result.outer.value as { inner: Marked };
    expect(outer.inner.status).toBe("fulfilled");
    expect(outer.inner.value).toBe(7);
    expect(await result.outer).toBe(outer);
  });

  it("returns values without promises as they are, and keeps promises it settled", async () => {
    const plain = { a: 1, deep: { b: [2] } };
    expect(await settle({ value: plain })).toBe(plain);
    expect(await settle({ value: undefined })).toBeUndefined();
    expect(await settle({ value: null })).toBeNull();
    const once = (await settle({ value: { p: Promise.resolve(1) } })) as { p: Marked };
    const again = (await settle({ value: once })) as { p: Marked };
    expect(again).toBe(once);
    expect(again.p).toBe(once.p);
  });

  it("copies only the containers on the way to a promise, and leaves the load's result untouched", async () => {
    const shared = { untouched: true };
    const input = { shared, list: [1, Promise.resolve(2)] };
    const result = (await settle({ value: input })) as typeof input;
    expect(result).not.toBe(input);
    expect(result.shared).toBe(shared);
    expect(input.list[1]).not.toHaveProperty("status");
  });

  it("walks no class instance, Map or Set", async () => {
    const inMap = Promise.resolve(1);
    const map = new Map([["p", inMap]]);
    class Box {
      p = Promise.resolve(1);
    }
    const box = new Box();
    const result = (await settle({ value: { map, box } })) as { map: Map<string, Marked>; box: Box };
    expect(result.map).toBe(map);
    expect(result.box).toBe(box);
    expect(isSettledPromise(map.get("p"))).toBe(false);
  });

  it("stops at a cycle and leaves an own __proto__ key a key", async () => {
    const cyclic: Record<string, unknown> = { p: Promise.resolve(1) };
    cyclic["self"] = cyclic;
    const result = (await settle({ value: cyclic })) as Record<string, unknown>;
    expect(result["self"]).toBe(cyclic);
    const polluting = JSON.parse('{"__proto__": {"polluted": true}, "p": 1}') as Record<string, unknown>;
    polluting["q"] = Promise.resolve(2);
    const copy = (await settle({ value: polluting })) as Record<string, unknown>;
    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
    expect(Object.hasOwn(copy, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("rejects with the first rejection as thrown, after every promise settled, at any depth", async () => {
    const order: string[] = [];
    const answer = { status: 404 };
    const late = new Promise((_, reject) =>
      setTimeout(() => {
        order.push("late");
        reject(new Error("late"));
      }, 5),
    );
    await expect(settle({ value: { deep: { first: Promise.reject(answer) }, late } })).rejects.toBe(answer);
    // `late` was listened to: no unhandled rejection, and it was awaited.
    expect(order).toEqual(["late"]);
  });

  it("stops waiting when the lever rejects", async () => {
    const reason = new Error("deadline");
    let pull!: (reason: unknown) => void;
    const lever = new Promise<never>((_, reject) => {
      pull = reject;
    });
    const settling = settle({ value: { never: new Promise(() => {}) }, lever });
    pull(reason);
    await expect(settling).rejects.toBe(reason);
  });
});
