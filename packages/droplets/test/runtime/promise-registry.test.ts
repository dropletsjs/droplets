import { afterEach, describe, expect, it } from "vitest";
import { createStamp, settle } from "../../src/runtime/load.ts";
import { BUILTIN_DECODERS, decodePayload, payloadRecordKey, settlePromise } from "../../src/runtime/payload-decode.ts";
import { encodePayload, wireEnvelope } from "../../src/runtime/payload-encode.server.ts";
import { isSettledPromise } from "../../src/runtime/payload-wire.ts";
import { deferred, dropletsRegistry, holdRecord, installRegistry, recordKey, releaseRecord } from "../../src/runtime/promise-registry.ts";
import { createRenderId } from "../../src/runtime/render-id.ts";

type Marked = Promise<unknown> & { status?: unknown; value?: unknown };

const RENDER = "q2Vb0kRZ8mT1xYc3";
const KEY = recordKey({ element: "djs-droplet", build: "36a187", droplet: "hello", render: RENDER });
const marker = (n: number | string) => ({ $$DROPLET_JS_PROMISE$$: `${KEY}:${n}` });

type WireInput = { value: unknown; key?: string };

/** What the browser gets of server data: settled with the render's ids, encoded, through JSON. */
async function wire({ value, key = KEY }: WireInput): Promise<Record<string, unknown>> {
  const data = encodePayload({ value: await settle({ value, stamp: createStamp({ prefix: key }) }), what: "server data" });
  return JSON.parse(JSON.stringify(wireEnvelope({ parts: { data } }))) as Record<string, unknown>;
}

type DecodeInput = { envelope: Record<string, unknown>; key?: string };

function decode({ envelope, key = KEY }: DecodeInput): Record<string, unknown> {
  return decodePayload({ envelope, decoders: BUILTIN_DECODERS, key });
}

afterEach(() => {
  delete (globalThis as { __DROPLETS_JS__?: unknown }).__DROPLETS_JS__;
});

describe("the Promise transport, end to end", () => {
  it("turns each settled promise back into a promise that reads at once, nested values decoded inside", async () => {
    const envelope = await wire({
      value: {
        later: Promise.resolve("soon"),
        done: Promise.resolve(undefined),
        deep: { list: [Promise.resolve(new Date(0))] },
        tags: Promise.resolve(new Map([["a", 1]])),
      },
    });
    const data = decode({ envelope })["data"] as Record<string, Marked> & { deep: { list: Marked[] } };
    expect(data["later"]?.status).toBe("fulfilled");
    expect(data["later"]?.value).toBe("soon");
    expect(await data["later"]).toBe("soon");
    expect(data["done"]?.status).toBe("fulfilled");
    expect(data["done"]?.value).toBeUndefined();
    expect(data.deep.list[0]?.value).toEqual(new Date(0));
    expect(data["tags"]?.value).toEqual(new Map([["a", 1]]));
    expect(isSettledPromise(data["later"])).toBe(true);
    expect(envelope).not.toHaveProperty("settled");
    expect(envelope).not.toHaveProperty("render");
    // `settle` in the browser keeps what the decoder made.
    expect(await settle({ value: data })).toBe(data);
  });

  it("names each promise <element>:<build>:<droplet>:<render>:<n> in settle, a marker in its place and its value under settled", async () => {
    const shared = Promise.resolve("twice");
    const envelope = await wire({
      value: {
        later: Promise.resolve("soon"),
        reviews: Promise.resolve({ when: new Date(0), tags: new Map([["a", 1]]), more: Promise.resolve("next") }),
        done: Promise.resolve(undefined),
        again: [shared, shared],
      },
    });
    const id = (n: number) => `${KEY}:${n}`;
    expect(envelope).toEqual({
      data: { later: marker(0), reviews: marker(1), done: marker(2), again: [marker(3), marker(3)] },
      transported: [
        [["data", "later"], "Promise"],
        [["data", "reviews"], "Promise"],
        [["data", "done"], "Promise"],
        [["data", "again", 0], "Promise"],
        [["data", "again", 1], "Promise"],
        [["settled", id(1), "when"], "Date"],
        [["settled", id(1), "tags"], "Map"],
        [["settled", id(1), "more"], "Promise"],
        [["settled", id(2)], "undefined"],
      ],
      settled: {
        [id(0)]: "soon",
        [id(1)]: { when: "1970-01-01T00:00:00.000Z", tags: [["a", 1]], more: marker(4) },
        [id(2)]: null,
        [id(3)]: "twice",
        [id(4)]: "next",
      },
      render: RENDER,
    });
    const data = decode({ envelope })["data"] as { later: Marked; reviews: Marked; done: Marked; again: Marked[] };
    expect(deferred({ key: KEY, id: id(0) }).promise).toBe(data.later);
    const reviews = data.reviews.value as { when: Date; tags: Map<string, number>; more: Marked };
    expect(reviews.when).toEqual(new Date(0));
    expect(reviews.tags).toEqual(new Map([["a", 1]]));
    expect(reviews.more).toBe(deferred({ key: KEY, id: id(4) }).promise);
    expect(reviews.more.value).toBe("next");
    expect(data.done.status).toBe("fulfilled");
    expect(data.done.value).toBeUndefined();
    expect(data.again[0]).toBe(data.again[1]);
    expect(data.again[0]?.value).toBe("twice");
  });

  it("counts on across a render's two loads, and keeps the id of a promise the second load hands on", async () => {
    const stamp = createStamp({ prefix: KEY });
    const server = (await settle({ value: { a: Promise.resolve(1) }, stamp })) as { a: Marked };
    const data = (await settle({ value: { a: server.a, b: Promise.resolve(2) }, stamp })) as { a: Marked; b: Marked };
    const encoded = encodePayload({ value: data, what: "load result" });
    expect(encoded.value).toEqual({ a: marker(0), b: marker(1) });
  });

  it("runs an author's transport over a promise's value too", async () => {
    class Money {
      constructor(readonly cents: number) {}
    }
    const transports = [{ name: "Money", encode: (value: unknown) => value instanceof Money && value.cents }];
    const settled = await settle({ value: { price: Promise.resolve(new Money(250)) }, stamp: createStamp({ prefix: KEY }) });
    const data = encodePayload({ value: settled, what: "server data", transports });
    const envelope = JSON.parse(JSON.stringify(wireEnvelope({ parts: { data } }))) as Record<string, unknown>;
    expect(envelope["transported"]).toEqual([
      [["data", "price"], "Promise"],
      [["settled", `${KEY}:0`], "Money"],
    ]);
    const decoders = new Map(BUILTIN_DECODERS).set("Money", (json) => new Money(json as number));
    const decoded = decodePayload({ envelope, decoders, key: KEY })["data"] as { price: Marked };
    expect(decoded.price.value).toEqual(new Money(250));
  });

  it("leaves an author's own marker key plain data where no Promise entry names it", async () => {
    const own = marker(0);
    const envelope = await wire({ value: { own } });
    expect(envelope).toEqual({ data: { own } });
    expect(decode({ envelope: structuredClone(envelope) })["data"]).toEqual({ own });
    const beside = await wire({ value: { own, later: Promise.resolve(1) } });
    const decoded = decode({ envelope: beside })["data"] as { own: unknown; later: Marked };
    expect(decoded.own).toEqual(own);
    expect(decoded.later.value).toBe(1);
  });

  it("refuses a promise settle() did not name", async () => {
    const settled = await settle({ value: { p: Promise.resolve(1) } });
    expect(() => encodePayload({ value: settled, what: "server data" })).toThrow(/settled without its render's id/);
  });

  it("settles an entry through settlePromise, as a /stream line will", () => {
    const entry = deferred({ key: KEY, id: `${KEY}:7` });
    settlePromise({ key: KEY, id: `${KEY}:7`, value: new Date(0) });
    expect((entry.promise as Marked).status).toBe("fulfilled");
    expect((entry.promise as Marked).value).toEqual(new Date(0));
  });

  it("takes the record key from the element and the render the payload names, never another element's", () => {
    const element = { element: "djs-droplet", build: "36a187", droplet: "hello", fresh: () => "freshRenderId000" };
    expect(payloadRecordKey({ envelope: { render: RENDER }, ...element })).toBe(KEY);
    expect(payloadRecordKey({ envelope: { render: RENDER }, ...element, render: RENDER })).toBe(KEY);
    expect(payloadRecordKey({ envelope: {}, ...element, render: RENDER })).toBe("djs-droplet:36a187:hello:freshRenderId000");
    expect(() => payloadRecordKey({ envelope: { render: RENDER }, ...element, render: "otherRenderId000" })).toThrow(
      /other than the markup's/,
    );
    for (const render of ["short", 1, "q2Vb0kRZ8mT1xYc3:0", "q2Vb0kRZ8mT1xY.3"]) {
      expect(() => payloadRecordKey({ envelope: { render }, ...element }), String(render)).toThrow(/not a render id/);
    }
  });

  it("refuses a promise id of another element, build, droplet or render", async () => {
    const foreign = [
      recordKey({ element: "other-droplet", build: "36a187", droplet: "hello", render: RENDER }),
      recordKey({ element: "djs-droplet", build: "ffffff", droplet: "hello", render: RENDER }),
      recordKey({ element: "djs-droplet", build: "36a187", droplet: "cart", render: RENDER }),
      recordKey({ element: "djs-droplet", build: "36a187", droplet: "hello", render: createRenderId() }),
    ];
    for (const key of foreign) {
      const envelope = await wire({ value: { p: Promise.resolve(1) }, key });
      expect(() => decode({ envelope }), key).toThrow(/another element or render/);
    }
    const settledOnly = { data: { p: marker(0) }, transported: [[["data", "p"], "Promise"]], settled: { [`${foreign[0]}:0`]: 1 } };
    expect(() => decode({ envelope: settledOnly })).toThrow(/another element or render/);
  });

  it("refuses a malformed promise marker or settled value, and touches no prototype", () => {
    const place = { data: { p: marker(0) }, transported: [[["data", "p"], "Promise"]] };
    const id = `${KEY}:0`;
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ ...place }, /no settled value/],
      [{ ...place, settled: {} }, /without its settled value/],
      [{ ...place, settled: { [`${KEY}:1`]: 1 } }, /without its promise/],
      [{ ...place, settled: { [id]: 1, [`${KEY}:1`]: 2 } }, /without its promise/],
      [{ ...place, settled: [1] }, /settled is not an object/],
      [{ ...place, settled: "x" }, /settled is not an object/],
      [{ ...place, settled: { [`${KEY}:01`]: 1 } }, /without its number/],
      [{ ...place, settled: { [`${KEY}:`]: 1 } }, /without its number/],
      [{ ...place, settled: { [`${KEY}:-1`]: 1 } }, /without its number/],
      [{ ...place, settled: { [id]: 1, [`${KEY}:1.5`]: 1 } }, /without its number/],
      [{ ...place, settled: { "0": 1 } }, /another element or render/],
      [{ data: { p: { $$DROPLET_JS_PROMISE$$: 0 } }, transported: place.transported, settled: { [id]: 1 } }, /not a string/],
      [{ data: { p: marker("01") }, transported: place.transported, settled: { [id]: 1 } }, /without its number/],
      [{ data: { p: marker("1234567890") }, transported: place.transported, settled: {} }, /without its number/],
      [{ data: { p: { $$DROPLET_JS_PROMISE$$: "0" } }, transported: place.transported, settled: { [id]: 1 } }, /another element or render/],
      [{ data: { p: id }, transported: place.transported, settled: { [id]: 1 } }, /marker that is not an object/],
      [{ data: { p: [marker(0)] }, transported: place.transported, settled: { [id]: 1 } }, /marker that is not an object/],
      [{ data: { p: { ...marker(0), x: 1 } }, transported: place.transported, settled: { [id]: 1 } }, /other keys/],
      [{ data: { p: {} }, transported: place.transported, settled: { [id]: 1 } }, /other keys/],
      [{ ...place, settled: { [id]: 1 }, transported: [...place.transported, [["settled"], "Date"]] }, /settled itself/],
      [{ ...place, settled: { [id]: 1 }, transported: [...place.transported, [["settled", `${KEY}:1`], "Date"]] }, /path key/],
      [
        { ...place, settled: { [id]: 1 }, transported: [...place.transported, [["settled", id, "x"], "Date"]] },
        /not an object or an array/,
      ],
      [{ ...place, settled: { [id]: "x" }, transported: [...place.transported, [["settled", id], "undefined"]] }, /not null/],
      [{ data: { p: 1 }, settled: { [id]: 1 } }, /without its promise/],
    ];
    for (const [envelope, error] of cases) {
      expect(() => decode({ envelope: structuredClone(envelope) }), JSON.stringify(envelope)).toThrow(error);
    }
    const m = JSON.stringify(marker(0));
    const polluting = [
      `{"data": {"__proto__": ${m}}, "transported": [[["data", "__proto__"], "Promise"]], "settled": {"${id}": 1}}`,
      `{"data": {"p": ${m}}, "transported": [[["data", "p"], "Promise"]], "settled": {"${id}": 1, "__proto__": {"status": "x"}}}`,
      `{"data": {"p": ${m}}, "transported": [[["data", "p"], "Promise"], [["settled", "__proto__"], "Date"]], "settled": {"${id}": 1}}`,
      `{"data": {"p": {"$$DROPLET_JS_PROMISE$$": "${id}", "__proto__": {"status": "x"}}}, "transported": [[["data", "p"], "Promise"]], "settled": {"${id}": 1}}`,
      `{"data": {"p": ${m}}, "transported": [[["data", "p"], "Promise"]], "settled": {"${id}": {"__proto__": {"value": 1}}}}`,
    ];
    expect(() => decode({ envelope: JSON.parse(polluting[0] as string) })).toThrow(/path key/);
    expect(() => decode({ envelope: JSON.parse(polluting[1] as string) })).toThrow(/another element or render/);
    expect(() => decode({ envelope: JSON.parse(polluting[2] as string) })).toThrow(/path key/);
    expect(() => decode({ envelope: JSON.parse(polluting[3] as string) })).toThrow(/other keys/);
    decode({ envelope: JSON.parse(polluting[4] as string) });
    expect(({} as Record<string, unknown>)["status"]).toBeUndefined();
    expect(({} as Record<string, unknown>)["value"]).toBeUndefined();
  });

  it("finds no Promise decoder without a record to keep it", () => {
    const id = `${KEY}:0`;
    const envelope = { data: { p: marker(0) }, transported: [[["data", "p"], "Promise"]], settled: { [id]: 1 } };
    expect(() => decodePayload({ envelope: structuredClone(envelope) })).toThrow(/no transport named "Promise"/);
    expect(() => decodePayload({ envelope: { data: {}, settled: { [id]: 1 } } })).toThrow(/no registry record/);
  });
});

describe("globalThis.__DROPLETS_JS__", () => {
  it("keys a record <element-name>:<build-hash>:<droplet-id>:<render-id>, its entries by promise id", () => {
    expect(KEY).toBe("djs-droplet:36a187:hello:q2Vb0kRZ8mT1xYc3");
    const registry = dropletsRegistry();
    expect((globalThis as { __DROPLETS_JS__?: unknown }).__DROPLETS_JS__).toBe(registry);
    expect(dropletsRegistry()).toBe(registry);
    const entry = deferred({ key: KEY, id: "0" });
    expect(deferred({ key: KEY, id: "0" })).toBe(entry);
    expect(deferred({ key: KEY, id: "1" })).not.toBe(entry);
    expect(registry.records.get(KEY)?.entries.get("0")).toBe(entry);
    expect(registry.records).toBeInstanceOf(Map);
  });

  it("drops a record when the last element reading it lets it go", () => {
    const { records } = dropletsRegistry();
    holdRecord({ key: KEY });
    holdRecord({ key: KEY });
    deferred({ key: KEY, id: "0" });
    releaseRecord({ key: KEY });
    expect(records.has(KEY)).toBe(true);
    releaseRecord({ key: KEY });
    expect(records.has(KEY)).toBe(false);
    releaseRecord({ key: KEY });
    expect(records.has(KEY)).toBe(false);
  });

  it("hands a prerendered fragment embedded twice the same promises, settled by the first read", async () => {
    const envelope = await wire({ value: { later: Promise.resolve({ word: "soon" }) } });
    const p1 = (decode({ envelope: structuredClone(envelope) })["data"] as { later: Marked }).later;
    const p2 = (decode({ envelope: structuredClone(envelope) })["data"] as { later: Marked }).later;
    expect(p2).toBe(p1);
    expect(p1.value).toEqual({ word: "soon" });
    expect(await p2).toBe(p1.value);
  });

  it("keeps two renders of one droplet apart", async () => {
    const other = recordKey({ element: "djs-droplet", build: "36a187", droplet: "hello", render: createRenderId() });
    const first = await wire({ value: { later: Promise.resolve("soon") } });
    const second = await wire({ value: { later: Promise.resolve("later") }, key: other });
    const p1 = (decode({ envelope: first })["data"] as { later: Marked }).later;
    const p2 = (decode({ envelope: second, key: other })["data"] as { later: Marked }).later;
    expect(p2).not.toBe(p1);
    expect([p1.value, p2.value]).toEqual(["soon", "later"]);
  });

  it("keeps a key from the page a key: __proto__ or constructor names nothing of Object.prototype", () => {
    for (const key of ["__proto__", "constructor", "toString"]) {
      const entry = deferred({ key, id: "0" });
      expect(dropletsRegistry().records.get(key)?.entries.get("0")).toBe(entry);
    }
    expect(Object.prototype).not.toHaveProperty("entries");
  });

  it("marks a rejected entry as React reads it, and the first settlement wins", async () => {
    const entry = deferred({ key: KEY, id: "0" });
    const reason = new Error("no");
    entry.reject(reason);
    entry.resolve("late");
    await expect(entry.promise).rejects.toBe(reason);
    expect((entry.promise as Marked & { reason?: unknown }).status).toBe("rejected");
    expect((entry.promise as Marked).value).toBeUndefined();
  });
});

describe("lines a host pushes to globalThis.__DROPLETS_JS__", () => {
  const global = globalThis as { __DROPLETS_JS__?: unknown };

  it("adopts an array pushed before /index.js loaded, its items kept as they came", () => {
    const early = { line: 1 };
    (global.__DROPLETS_JS__ ??= []) as unknown[];
    (global.__DROPLETS_JS__ as unknown[]).push(early, '{"__proto__": {"polluted": true}}');
    expect(installRegistry()).toEqual({ replaced: false });
    const registry = dropletsRegistry();
    expect(global.__DROPLETS_JS__).toBe(registry);
    expect(registry.queue).toEqual([early, '{"__proto__": {"polluted": true}}']);
    expect(registry.queue[0]).toBe(early);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("queues a line pushed after /index.js loaded, the host's ??= keeping the registry", () => {
    const registry = dropletsRegistry();
    const host = (global.__DROPLETS_JS__ ??= []) as { push(...lines: unknown[]): number };
    expect(host).toBe(registry);
    host.push(JSON.parse('{"__proto__": {"polluted": true}}'), "two");
    expect(registry.queue).toHaveLength(2);
    expect(registry.queue[1]).toBe("two");
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(installRegistry()).toEqual({ replaced: false });
    expect(dropletsRegistry()).toBe(registry);
  });

  it("replaces anything else at the name, and says so", () => {
    global.__DROPLETS_JS__ = { not: "ours" };
    expect(installRegistry()).toEqual({ replaced: true });
    expect(dropletsRegistry().queue).toEqual([]);
  });
});

describe("createRenderId", () => {
  it("is 12 random bytes as 16 base64url characters", () => {
    const ids = new Set(Array.from({ length: 50 }, () => createRenderId()));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
  });
});
