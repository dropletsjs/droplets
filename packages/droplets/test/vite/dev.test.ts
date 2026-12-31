import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import type { EnvironmentModuleNode, ViteDevServer } from "vite";
import { logger } from "../../src/core/logger.ts";
import { propsKey } from "../../src/runtime/props.ts";
import type { SsrModule } from "../../src/server/app.ts";
import { createInitialState } from "../../src/vite/state.ts";
import {
  affectedDroplets,
  classifyChange,
  createDevApp,
  dropletForFile,
  extractDropletIdFromModuleId,
  extractLoadFromModuleId,
  withDevContext,
} from "../../src/vite/dev.ts";

describe("extractDropletIdFromModuleId", () => {
  it.each([
    ["/proj/src/droplets/hello/+droplet.svelte", "hello"],
    ["/proj/src/droplets/hello-world/+Droplet.svelte?svelte&type=style", "hello-world"],
    ["/proj/src/droplets/hello-world/+droplet.vue?vue&type=style&index=0&lang.css", "hello-world"],
    ["C:\\proj\\src\\droplets\\clock\\+droplet.svelte", "clock"],
    // Not lowercase kebab-case: not a droplet.
    ["/proj/src/droplets/HelloWorld/+droplet.svelte", null],
    ["/proj/src/droplets/hello/Badge.svelte", null],
    // Load files are not components.
    ["/proj/src/droplets/hello/+droplet.ts", null],
    ["/proj/src/droplets/hello/+droplet.server.ts", null],
    ["/proj/src/droplets/drops/+droplet.svelte", "drops"],
    ["/proj/src/lib/+droplet.svelte", "lib"],
    ["/proj/src/droplets/tpl/+droplet.fake.js", "tpl"],
  ])("%s -> %s", (id, expected) => {
    expect(extractDropletIdFromModuleId({ id })).toBe(expected);
  });

  it("matches only the configured extensions when given", () => {
    expect(extractDropletIdFromModuleId({ id: "/p/src/droplets/a/+droplet.svelte", extensions: [".vue"] })).toBeNull();
    expect(extractDropletIdFromModuleId({ id: "/p/src/droplets/a/+droplet.vue", extensions: [".vue"] })).toBe("a");
  });
});

describe("dropletForFile", () => {
  const root = "/proj/src/droplets";
  it("maps files inside a droplet folder to its id", () => {
    expect(dropletForFile({ dropletsRoot: root, file: "/proj/src/droplets/hello-world/+droplet.ts" })).toBe("hello-world");
    expect(dropletForFile({ dropletsRoot: root, file: "/proj/src/droplets/HelloWorld/+droplet.ts" })).toBeNull();
    expect(dropletForFile({ dropletsRoot: root, file: "/proj/src/droplets/hello/nested/util.ts" })).toBe("hello");
  });
  it("ignores files outside the root", () => {
    expect(dropletForFile({ dropletsRoot: root, file: "/proj/src/lib/Badge.svelte" })).toBeNull();
    expect(dropletForFile({ dropletsRoot: root, file: "/proj/src/droplets" })).toBeNull();
    expect(dropletForFile({ dropletsRoot: root, file: "/proj/src/droplets-other/x/+droplet.svelte" })).toBeNull();
    // No id is reserved: every route lives under /droplets/.
    expect(dropletForFile({ dropletsRoot: root, file: "/proj/src/droplets/drops/+droplet.svelte" })).toBe("drops");
  });
});

type NodeInput = { id: string; importers?: EnvironmentModuleNode[] };

/** Minimal module-graph nodes: an id and who imports them. */
function node({ id, importers = [] }: NodeInput): EnvironmentModuleNode {
  return { id, importers: new Set(importers) } as unknown as EnvironmentModuleNode;
}

describe("affectedDroplets", () => {
  const root = "/proj/src/droplets";

  it("short-circuits for files inside a droplet folder", () => {
    const found = affectedDroplets({ dropletsRoot: root, file: "/proj/src/droplets/clock/+droplet.server.ts", modules: [] });
    expect([...found]).toEqual(["clock"]);
  });

  it("walks importers up to every droplet entry, once each", () => {
    const hello = node({ id: "/proj/src/droplets/hello/+droplet.svelte" });
    const world = node({ id: "/proj/src/droplets/world/+droplet.svelte" });
    const card = node({ id: "/proj/src/lib/Card.svelte", importers: [hello, world] });
    const badge = node({ id: "/proj/src/lib/Badge.svelte", importers: [card, hello] });
    // A cycle must not hang the walk.
    card.importers.add(badge);

    const found = affectedDroplets({ dropletsRoot: root, file: "/proj/src/lib/Badge.svelte", modules: [badge] });
    expect([...found].sort()).toEqual(["hello", "world"]);
  });

  it("returns nothing for files no droplet depends on", () => {
    const util = node({ id: "/proj/src/lib/util.ts", importers: [node({ id: "/proj/src/other.ts" })] });
    expect(affectedDroplets({ dropletsRoot: root, file: "/proj/src/lib/util.ts", modules: [util] }).size).toBe(0);
  });
});

describe("classifyChange: what an edit touches, per droplet", () => {
  const root = "/proj/src/droplets";
  const serverFile = (file: string) => /\.server\./.test(file) || file.includes("/server/");
  type AtInput = { file: string; modules?: EnvironmentModuleNode[] };

  const at = ({ file, modules = [] }: AtInput) =>
    Object.fromEntries(classifyChange({ dropletsRoot: root, file, modules, extensions: [".svelte"], isServerFile: serverFile }));

  it("tells a droplet's load files from its component in its folder", () => {
    expect(at({ file: "/proj/src/droplets/clock/+droplet.server.ts" })).toEqual({
      clock: { component: false, load: true, universal: false },
    });
    expect(at({ file: "/proj/src/droplets/clock/+droplet.ts" })).toEqual({ clock: { component: false, load: true, universal: true } });
    expect(at({ file: "/proj/src/droplets/clock/db.server.ts" })).toEqual({ clock: { component: false, load: true, universal: false } });
    expect(at({ file: "/proj/src/droplets/clock/server/db.ts" })).toEqual({ clock: { component: false, load: true, universal: false } });
    expect(at({ file: "/proj/src/droplets/clock/+droplet.svelte" })).toEqual({ clock: { component: true, load: false, universal: false } });
    expect(at({ file: "/proj/src/droplets/clock/Face.svelte" })).toEqual({ clock: { component: true, load: false, universal: false } });
  });

  it("traces a shared file to the components and the loads that import it", () => {
    const hello = node({ id: "/proj/src/droplets/hello/+droplet.svelte" });
    const worldLoad = node({ id: "/proj/src/droplets/world/+droplet.server.ts" });
    const pageLoad = node({ id: "/proj/src/droplets/page/+droplet.ts" });
    const util = node({ id: "/proj/src/lib/format.ts", importers: [hello, worldLoad, pageLoad] });
    expect(at({ file: "/proj/src/lib/format.ts", modules: [util] })).toEqual({
      hello: { component: true, load: false, universal: false },
      world: { component: false, load: true, universal: false },
      page: { component: false, load: true, universal: true },
    });
  });

  it("reaches nothing from a file no droplet imports", () => {
    expect(
      at({
        file: "/proj/src/lib/util.ts",
        modules: [node({ id: "/proj/src/lib/util.ts", importers: [node({ id: "/proj/src/other.ts" })] })],
      }),
    ).toEqual({});
  });

  it("reads a load file's droplet off its id", () => {
    expect(extractLoadFromModuleId({ id: "/p/src/droplets/hello-world/+droplet.server.ts?t=1" })).toEqual({
      droplet: "hello-world",
      server: true,
    });
    expect(extractLoadFromModuleId({ id: "/p/src/droplets/HelloWorld/+droplet.server.ts" })).toBeNull();
    expect(extractLoadFromModuleId({ id: "/p/src/droplets/a/+droplet.js" })).toEqual({ droplet: "a", server: false });
    expect(extractLoadFromModuleId({ id: "/p/src/droplets/a/+droplet.svelte" })).toBeNull();
  });
});

describe("createDevApp: the error page gets the request's props", () => {
  const app = (module: SsrModule) =>
    createDevApp({
      server: { environments: {} } as unknown as ViteDevServer,
      state: createInitialState(),
      runtime: { loadSsrModule: async () => module, refreshDropletMap: async () => {}, folderById: () => new Map() },
    });

  it("for a live render that failed", async () => {
    const error = { message: "boom" };
    const renderError = vi.fn(async () => ({ html: "<p>failed</p>" }));
    const result = await app({ renderDroplet: async () => ({ failed: true, error }), renderError }).request(
      "http://localhost/droplets/hello?who=me",
    );
    expect(result.status).toBe(500);
    expect(await result.text()).toContain("<p>failed</p>");
    expect(renderError).toHaveBeenCalledWith("hello", error, { who: "me" });
  });

  it("for a listed entry whose render failed", async () => {
    const error = { message: "boom" };
    const renderError = vi.fn(async () => ({ html: "<p>failed</p>" }));
    const result = await app({
      getDropletMeta: () => ({ exists: true, ssr: true, prerender: true }),
      prerenderKeys: async () => [propsKey({ who: "me" })],
      renderDroplet: async () => ({ failed: true, error }),
      renderError,
    }).request("http://localhost/droplets/hello?who=me");
    expect(await result.text()).toContain("<p>failed</p>");
    expect(renderError).toHaveBeenCalledWith("hello", error, { who: "me" });
  });
});

describe("createDevApp: a listed entry hydrates as a live render does", () => {
  const records = { value: [["k0", "value", "from the server"]], transported: [] };
  const app = (module: SsrModule) =>
    createDevApp({
      server: { environments: {} } as unknown as ViteDevServer,
      state: createInitialState(),
      runtime: { loadSsrModule: async () => module, refreshDropletMap: async () => {}, folderById: () => new Map() },
    });

  it.each([
    ["the droplet", { renderDroplet: async () => ({ html: "<p>ok</p>", renderId: "render-1", recordsWire: records }) }],
    [
      "its error page",
      {
        renderDroplet: async () => ({ failed: true, error: { message: "boom" } }),
        renderError: async () => ({ html: "<p>failed</p>", renderId: "render-1", recordsWire: records }),
      },
    ],
  ] satisfies [string, SsrModule][])("%s carries its render id and its records", async (_, module) => {
    const response = await app({
      getDropletMeta: () => ({ exists: true, ssr: true, prerender: true }),
      prerenderKeys: async () => [propsKey({})],
      ...module,
    }).request("http://localhost/droplets/hello");
    const html = await response.text();
    expect(html).toContain('data-droplet-render="render-1"');
    expect(html).toContain('"records":[["k0","value","from the server"]]');
  });
});

describe("createDevApp: client.js", () => {
  it("is never cached: its URL stays the same when Vite optimizes a dependency again", async () => {
    const dev = createDevApp({
      server: {
        environments: { client: { transformRequest: async () => ({ code: "export const mount = () => {};" }) } },
      } as unknown as ViteDevServer,
      state: createInitialState(),
      runtime: {
        loadSsrModule: async () => ({ getDropletMeta: async () => ({ exists: true, ssr: true }) }) as unknown as SsrModule,
        refreshDropletMap: async () => {},
        folderById: () => new Map([["note", "note"]]),
      },
    });
    const response = await dev.request("http://localhost/droplets/note/client.js?c=b1");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("createDevApp: prerender files", () => {
  const app = (module: SsrModule = {}) =>
    createDevApp({
      server: { environments: {} } as unknown as ViteDevServer,
      state: createInitialState(),
      runtime: { loadSsrModule: async () => module, refreshDropletMap: async () => {}, folderById: () => new Map() },
    });

  it("answers a file's URL 404 in plain text, warning once per path, and names the live fragment", async () => {
    const warn = vi.spyOn(logger, "report").mockImplementation(() => {});
    try {
      const dev = app();
      const notice =
        "/assets/prerendered/testimonials/page-2: prerender files are written by vite build only, with location and host set in droplets.config.ts; vite dev writes and serves none. In dev, ask for the live fragment /droplets/testimonials; to test the files, run vite build and vite preview (with location set, the URLs inside a file point at that location).";
      for (let i = 0; i < 2; i++) {
        const response = await dev.request("http://localhost/assets/prerendered/testimonials/page-2");
        expect(response.status).toBe(404);
        expect(response.headers.get("content-type")).toBe("text/plain; charset=UTF-8");
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.text()).toBe(`Not Found\n\n${notice}\n`);
      }
      expect((await dev.request("http://localhost/assets/prerendered/testimonials/page-2.html")).status).toBe(404);
      expect(await (await dev.request("http://localhost/assets/prerendered/Bad_Id/x")).text()).toContain(
        "the live fragment /droplets/<id>;",
      );
      expect(warn.mock.calls.map(([{ message, params }]) => ({ code: message.code, params }))).toEqual([
        { code: "prerender-file-in-dev", params: { path: "/assets/prerendered/testimonials/page-2", id: "testimonials" } },
        { code: "prerender-file-in-dev", params: { path: "/assets/prerendered/testimonials/page-2.html", id: "testimonials" } },
        { code: "prerender-file-in-dev", params: { path: "/assets/prerendered/Bad_Id/x", id: "<id>" } },
      ]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("withDevContext", () => {
  it("writes the context onto a gzipped fragment, answered plain", async () => {
    const html = `<djs-droplet data-droplet="note" data-droplet-build="b1"><p>${"note ".repeat(300)}</p></djs-droplet>`;
    const response = new Response(gzipSync(html), {
      headers: { "content-type": "text/html; charset=UTF-8", "content-encoding": "gzip", vary: "accept-encoding" },
    });
    const out = await withDevContext({ response, context: { host: "https://host.test/", props: { id: "7" } } });
    expect(out.headers.get("content-encoding")).toBeNull();
    expect(out.headers.get("vary")).toBe("accept-encoding");
    const body = await out.text();
    const encoded = body.match(/^<djs-droplet data-droplet="note" data-droplet-build="b1" data-droplet-context="([^"]+)">/)?.[1];
    expect(JSON.parse(Buffer.from(encoded ?? expect.unreachable("data-droplet-context"), "base64").toString())).toEqual({
      host: "https://host.test/",
      props: { id: "7" },
    });
    expect(body).toContain("note note");
  });

  it("leaves a fragment that carries its context script alone, JSON or base64", async () => {
    for (const [type, text] of [
      ["application/json", '{"props":{}}'],
      ["application/text", "eyJwcm9wcyI6e319"],
    ]) {
      const html = `<djs-droplet data-droplet="note"><script type="${type}" data-droplet-payload="context">${text}</script></djs-droplet>`;
      const response = new Response(html, { headers: { "content-type": "text/html; charset=UTF-8" } });
      const out = await withDevContext({ response, context: { host: "https://host.test/", props: { id: "7" } } });
      expect(await out.text(), type).toBe(html);
    }
  });
});
