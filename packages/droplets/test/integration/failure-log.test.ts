/**
 * What the server logs when a droplet fails, through a real Vite: `vite dev`,
 * the prerender of `vite build` and the built server. The file names come
 * from the plugin's scan of the folders, so only a real project shows them.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { onFreePort } from "@dropletsjs/shared/vitest";
import { createBuilder, createServer, type ViteDevServer } from "vite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeRenderer } from "../../src/testing/index.ts";
import { droplets, type DropletsAdapter } from "../../src/vite.ts";

const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));

const fakeAdapter: DropletsAdapter = {
  name: "fake",
  serverEntry: resolve(fixtures, "app/fake-entry.js"),
  serverFile: "server.js",
  separateSsrBundle: true,
};

const COMPONENT = "export default () => `<p>fine</p>`;\n";
const BROKEN_COMPONENT = 'export default () => {\n  throw new Error("component broke");\n};\n';
const ERROR_PAGE = "export default () => `<p>sorry</p>`;\n";

const FILES: Record<string, string> = {
  "server-load/+droplet.fake.js": COMPONENT,
  "server-load/+droplet.server.ts": 'export const load = () => {\n  throw new Error("server load broke");\n};\n',
  "server-load/+error.fake.js": ERROR_PAGE,
  "shared-load/+droplet.fake.js": COMPONENT,
  "shared-load/+droplet.js": 'export const load = () => {\n  throw new Error("load broke");\n};\n',
  "shared-load/+error.fake.js": ERROR_PAGE,
  "component/+droplet.fake.js": BROKEN_COMPONENT,
  "component/+error.fake.js": ERROR_PAGE,
  "no-page/+droplet.fake.js": BROKEN_COMPONENT,
  "broken-page/+droplet.fake.js": BROKEN_COMPONENT,
  "broken-page/+error.fake.js": 'export default () => {\n  throw new Error("error page broke");\n};\n',
  "stored/+droplet.fake.js": `export const prerender = true;\n\n${BROKEN_COMPONENT}`,
  "stored/+error.fake.js": ERROR_PAGE,
};

/** The code, the droplet and the file of a logged block, and the error's message. */
type Line = [code: string, droplet: string | undefined, file: string | undefined, error: string];

const EXPECTED: Record<string, Line[]> = {
  "server-load": [["droplet-load-failed", "server-load", "+droplet.server.ts", "server load broke"]],
  "shared-load": [["droplet-load-failed", "shared-load", "+droplet.js", "load broke"]],
  component: [["droplet-render-failed", "component", "+droplet.fake.js", "component broke"]],
  // The request's own line follows, as for any request that answers 500 without a page.
  "no-page": [
    ["droplet-render-failed", "no-page", "+droplet.fake.js", "component broke"],
    ["request-failed", undefined, undefined, "component broke"],
  ],
  "broken-page": [
    ["droplet-render-failed", "broken-page", "+droplet.fake.js", "component broke"],
    ["request-failed", undefined, undefined, "error page broke"],
  ],
};

let root = "";
let logged = vi.spyOn(console, "error");

function lines(): Line[] {
  return logged.mock.calls.map(([block, error]): Line => {
    const text = String(block);
    return [
      text.match(/^droplets error (\S+)/)?.[1] ?? text,
      text.match(/^ {2}droplet: (.+)$/m)?.[1],
      text.match(/^ {2}file: (.+)$/m)?.[1],
      (error as Error).message,
    ];
  });
}

beforeAll(async () => {
  root = await mkdtemp(join(fixtures, ".failure-log-"));
  for (const [file, contents] of Object.entries(FILES)) {
    const path = join(root, "src/droplets", file);
    await mkdir(resolve(path, ".."), { recursive: true });
    await writeFile(path, contents);
  }
});

afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => logged.mockRestore());

describe("what a failing droplet logs under vite dev", () => {
  let server: ViteDevServer;
  let origin = "";

  beforeAll(async () => {
    server = await onFreePort({
      start: async (port) => {
        const dev = await createServer({
          root,
          configFile: false,
          logLevel: "silent",
          plugins: [droplets({ renderers: [fakeRenderer()] })],
          server: { port, strictPort: true, host: "127.0.0.1" },
        });
        await dev.listen().catch(async (error: unknown) => {
          await dev.close();
          throw error;
        });
        return dev;
      },
    });
    origin = server.resolvedUrls?.local[0]?.replace(/\/$/, "") ?? "";
  }, 60_000);

  afterAll(async () => {
    await server?.close();
  });

  it.each(Object.entries(EXPECTED))("%s", async (droplet, expected) => {
    expect((await fetch(`${origin}/droplets/${droplet}`)).status).toBe(500);
    expect(lines()).toEqual(expected);
  });
});

describe("what a failing droplet logs in a build", () => {
  let stderr = "";

  beforeAll(async () => {
    // The prerender renders in a worker thread, whose console is this process's stderr.
    const written = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
    try {
      const builder = await createBuilder({
        root,
        configFile: false,
        logLevel: "silent",
        plugins: [droplets({ adapter: fakeAdapter, renderers: [fakeRenderer()] })],
      });
      await builder.buildApp();
    } finally {
      written.mockRestore();
    }
  }, 120_000);

  it("names the component of a prerendered droplet, once", () => {
    expect(stderr.match(/^droplets error .+$/gm)).toEqual(["droplets error droplet-render-failed"]);
    expect(stderr).toContain("  droplet: stored\n  file: +droplet.fake.js\n");
  });

  it.each(Object.entries(EXPECTED))("%s, on the built server", async (droplet, expected) => {
    const { createServerApp, resolveConfig } = await import("../../src/index.ts");
    const ssr = await import(pathToFileURL(join(root, "dist/server/entry-server.js")).href);
    const assets = {
      buildHash: "x",
      loadClientModule: async () => null,
      loadEntryClient: async () => null,
      entryModule: async () => null,
      loadGlobalStyle: async () => null,
      dropletStyles: async () => [],
      loadIndex: async () => null,
      externals: [],
      assetHandler: () => new Response("Not Found", { status: 404 }),
    };
    const app = createServerApp({ ssr, config: resolveConfig({}), assets });
    expect((await app.request(`http://drops.test/droplets/${droplet}`)).status).toBe(500);
    expect(lines()).toEqual(expected);
  });
});
