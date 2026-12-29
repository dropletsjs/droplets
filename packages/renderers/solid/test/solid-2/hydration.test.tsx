/** The server's output, hydrated: rendered by the server build of Solid, in a Vite server, as `vite dev` does. */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import compile from "@solidjs/vite-plugin";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import type { ServerRenderOutput } from "@dropletsjs/droplets";
import { hydrate, unmount } from "../../src/solid-2/client.ts";
import { Guarded, Halting, Hello, Later, Toggling } from "./components.tsx";
import { byTestId, contextFor, recordingHost, targetWith } from "./host.ts";

const components = { Guarded, Halting, Hello, Later, Toggling };
type Name = keyof typeof components;
type HydrationState = { done?: boolean; r: Record<string, unknown> };

let server: ViteDevServer;
let renderer: { render: (module: object, props: object, context: object) => Promise<ServerRenderOutput> };
let onServer: Record<string, unknown>;
let logged: MockInstance[];

beforeAll(async () => {
  server = await createServer({
    root: resolve(dirname(fileURLToPath(import.meta.url)), "../.."),
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
    plugins: [compile({ ssr: false, solid: { hydratable: true } })],
  });
  renderer = (await server.ssrLoadModule("/src/solid-2/server.ts")) as typeof renderer;
  onServer = await server.ssrLoadModule("/test/solid-2/components.tsx");
});

afterAll(() => server.close());

beforeEach(() => {
  logged = (["warn", "error"] as const).map((level) => vi.spyOn(console, level));
});

afterEach(() => {
  document.body.replaceChildren();
  for (const level of logged) expect(level).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type ServerRenderInput = { name: Name; data: unknown; renderId: string };

/** The HTML, and the records as they reach the browser: through JSON. */
async function serverRender({ name, data, renderId }: ServerRenderInput) {
  const output = await renderer.render({ default: onServer[name] }, { data }, { droplet: "hello", kind: "droplet", renderId });
  if (typeof output === "string") return { html: output, records: undefined };
  return { html: output.html, records: JSON.parse(JSON.stringify(output.records)) as unknown };
}

type HydrateInput = { name: Name; data: unknown; target: HTMLElement; renderId: string; records?: unknown };

function hydrateIn({ name, data, target, renderId, records }: HydrateInput) {
  const children = recordingHost();
  const module = { default: components[name] };
  const handle = hydrate(module, target, { data } as never, contextFor({ target, renderId, children, records }));
  return { handle, children };
}

function hydrationState(): HydrationState {
  return (globalThis as unknown as { _$HY: HydrationState })._$HY;
}

type ClickedInput = { target: HTMLElement; count: string };

async function clicked({ target, count }: ClickedInput): Promise<void> {
  byTestId({ root: target, id: "count" }).click();
  await vi.waitFor(() => expect(byTestId({ root: target, id: "count" }).textContent).toBe(count));
}

describe("hydrate()", () => {
  it("adopts the server markup and the server marker in place", async () => {
    const data = { greeting: "Hello Ana!" };
    const { html } = await serverRender({ name: "Hello", data, renderId: "h1x" });
    const target = targetWith({ html });
    const greeting = byTestId({ root: target, id: "greeting" });
    const marker = target.querySelector("[data-droplet-children]");

    const { handle, children } = hydrateIn({ name: "Hello", data, target, renderId: "h1x" });
    expect(byTestId({ root: target, id: "greeting" })).toBe(greeting);
    expect(children.filled).toEqual([marker]);
    expect(target.querySelectorAll("[data-droplet-children]")).toHaveLength(1);
    await clicked({ target, count: "1" });

    unmount(handle);
    expect(children.emptied).toEqual([[marker, true]]);
  });

  it("fills a fresh marker once the server's left", async () => {
    const { html } = await serverRender({ name: "Toggling", data: {}, renderId: "t1" });
    const target = targetWith({ html });
    const first = target.querySelector("[data-droplet-children]");
    const { handle, children } = hydrateIn({ name: "Toggling", data: {}, target, renderId: "t1" });
    expect(children.filled).toEqual([first]);
    byTestId({ root: target, id: "toggle" }).click();
    await vi.waitFor(() => expect(children.emptied).toEqual([[first, true]]));
    byTestId({ root: target, id: "toggle" }).click();
    await vi.waitFor(() => expect(children.filled).toHaveLength(2));
    expect(children.filled[1]).not.toBe(first);
    unmount(handle);
  });

  it("hydrates a second droplet in place after Solid marked the page's hydration done", async () => {
    const [one, two] = [{ greeting: "one" }, { greeting: "two" }];
    const first = targetWith(await serverRender({ name: "Hello", data: one, renderId: "aaa" }));
    const second = targetWith(await serverRender({ name: "Hello", data: two, renderId: "bbb" }));
    hydrateIn({ name: "Hello", data: one, target: first, renderId: "aaa" });
    await clicked({ target: first, count: "1" });
    // What Solid leaves once a hydration is through.
    hydrationState().done = true;

    const greeting = byTestId({ root: second, id: "greeting" });
    const { children } = hydrateIn({ name: "Hello", data: two, target: second, renderId: "bbb" });
    expect(byTestId({ root: second, id: "greeting" })).toBe(greeting);
    expect(children.filled).toEqual([second.querySelector("[data-droplet-children]")]);
    await clicked({ target: second, count: "1" });
    await clicked({ target: first, count: "2" });
  });
});

describe("hydrate(), with records", () => {
  it("reads what the server's async work settled to, each instance of a droplet its own, and never waits for its own run of it", async () => {
    // Solid still calls it, for the signals it reads, and leaves its result.
    const compute = () => new Promise(() => {});
    const instances = await Promise.all(
      ["ana", "bo"].map(async (name) => {
        const rendered = await serverRender({
          name: "Later",
          data: { name, compute: async () => name.toUpperCase() },
          renderId: `r${name}`,
        });
        const target = targetWith(rendered);
        return { name, target, later: byTestId({ root: target, id: "later" }), records: rendered.records };
      }),
    );
    // The last one first, as visible droplets may.
    for (const { name, target, records } of instances.toReversed()) {
      hydrateIn({ name: "Later", data: { name, compute }, target, renderId: `r${name}`, records });
      expect(hydrationState().r).toEqual({});
    }
    for (const { name, target, later } of instances) {
      await clicked({ target, count: "1" });
      expect(byTestId({ root: target, id: "later" })).toBe(later);
      expect(later.textContent).toBe(`Hello ${name.toUpperCase()}`);
    }
  });

  it("rebuilds an error from its message, for the component's own <Errored>", async () => {
    const compute = () => Promise.reject(new Error("no such name"));
    const rendered = await serverRender({ name: "Guarded", data: { name: "ana", compute }, renderId: "g1" });
    // Solid's development build says so on the server.
    vi.mocked(console.error).mockClear();
    vi.mocked(console.warn).mockClear();
    const target = targetWith(rendered);
    const caught = byTestId({ root: target, id: "caught" });
    hydrateIn({ name: "Guarded", data: { name: "ana", compute }, target, renderId: "g1", records: rendered.records });
    expect(byTestId({ root: target, id: "caught" })).toBe(caught);
    expect(caught.textContent).toBe("no such name");
  });

  it("takes records as data: a __proto__ key, or a list that is none, leaves Object.prototype and the page's state alone", async () => {
    const data = { greeting: "Hello Ana!" };
    const { html } = await serverRender({ name: "Hello", data, renderId: "p1" });
    const { r } = hydrationState();
    const lists: unknown[] = [
      JSON.parse('[["__proto__","value",{"polluted":true}],["constructor","error","x"],["ok","rejected","x"]]'),
      [null, 7, ["only"], [{}, "value", 1]],
      { __proto__: null, length: 1 },
      "__proto__",
    ];
    for (const records of lists) {
      const target = targetWith({ html });
      hydrateIn({ name: "Hello", data, target, renderId: "p1", records });
      await clicked({ target, count: "1" });
      expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
      expect(Object.getPrototypeOf(r)).toBe(Object.prototype);
      expect(Object.getOwnPropertyNames(r)).toEqual([]);
    }
  });

  it("takes them out when the hydration throws, and leaves the page's other droplets running", async () => {
    vi.stubGlobal("reportError", vi.fn());
    const data = { greeting: "Hello Ana!" };
    const other = targetWith(await serverRender({ name: "Hello", data, renderId: "o1" }));
    hydrateIn({ name: "Hello", data, target: other, renderId: "o1" });

    const { html } = await serverRender({ name: "Halting", data: { on: "browser" }, renderId: "x1" });
    const hydrateHalting = () =>
      hydrateIn({
        name: "Halting",
        data: { on: "browser" },
        target: targetWith({ html }),
        renderId: "x1",
        records: [["x1zz", "value", 1]],
      });
    expect(hydrateHalting).toThrow("boom");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("REACTIVITY_HALTED"));
    expect(hydrationState().r).toEqual({});
    await clicked({ target: other, count: "1" });
    // Solid's own report of it, some of it later.
    vi.mocked(console.error).mockClear();
    vi.mocked(console.warn).mockClear();
  });

  it("hydrates a hundred instances of one droplet, each with its records", async ({ annotate }) => {
    const compute = async (name: string) => name.toUpperCase();
    const instances = await Promise.all(
      Array.from({ length: 100 }, async (_, at) => {
        const [name, renderId] = [`guest ${at}`, `i${at}_`];
        const rendered = await serverRender({ name: "Later", data: { name, compute }, renderId });
        return { name, renderId, target: targetWith(rendered), records: rendered.records };
      }),
    );
    const start = performance.now();
    for (const { name, renderId, target, records } of instances)
      hydrateIn({ name: "Later", data: { name, compute }, target, renderId, records });
    const elapsed = performance.now() - start;
    await annotate(`100 instances hydrated in ${elapsed.toFixed(1)} ms`);
    for (const { name, target } of instances) {
      expect(byTestId({ root: target, id: "later" }).textContent).toBe(`Hello ${name.toUpperCase()}`);
      byTestId({ root: target, id: "count" }).click();
    }
    await vi.waitFor(() => {
      for (const { target } of instances) expect(byTestId({ root: target, id: "count" }).textContent).toBe("1");
    });
  });
});
