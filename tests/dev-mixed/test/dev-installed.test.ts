/**
 * `vite dev` on the packages as a user has them: installed, as real
 * directories in `node_modules`, where every other suite runs them through
 * the workspace's links. Vite discovers no dependency from a module inside
 * `node_modules`, so whatever a renderer's browser code imports and its
 * plugin does not list reaches the page unbundled: CommonJS without the
 * export the renderer asks for, or a second copy of the framework.
 *
 * One project per renderer: in a shared one, another droplet's import could
 * register the dependency and hide a missing one. The packages are the
 * packed ones; the frameworks and the packages' own dependencies are the
 * workspace's. Each project starts on a cold cache, and its droplet, one of
 * the fixture's, must show its server markup, hydrate and answer a click,
 * with no error in the console and, but for Lit, every framework module from
 * Vite's optimized dependencies.
 */
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium, type Browser } from "@playwright/test";
import { listensOn, onFreePort, stopServer } from "@dropletsjs/shared/vitest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Installed = {
  /** The folder under `packages/renderers/`. */
  renderer: string;
  /** Its export, for `renderers: [<factory>()]`. */
  factory: string;
  /** The fixture's droplet. */
  droplet: string;
  /** In the markup the server renders. */
  text: string;
  /** Handlebars has no state to click. */
  counts?: false;
  /** The page loads a second copy of the framework, which works. */
  copies?: true;
};

// Lit's client loads its own `lit-html` next to the component's. Listing it
// for Vite would have a component with more imports from `lit` optimize the
// two again, and the page keep the first `client.js`, with a `LitElement`
// that is no longer the component's.
const RENDERERS: readonly Installed[] = [
  { renderer: "react", factory: "react", droplet: "react-hello", text: "React greets the host" },
  { renderer: "preact", factory: "preact", droplet: "preact-hello", text: "Preact greets the host" },
  { renderer: "hono-jsx", factory: "honoJsx", droplet: "hono-hello", text: "Hono greets the host" },
  { renderer: "handlebars", factory: "handlebars", droplet: "hbs-live", text: "Handlebars live greets the host", counts: false },
  { renderer: "vue", factory: "vue", droplet: "vue-hello", text: "Vue greets the host" },
  { renderer: "svelte", factory: "svelte", droplet: "svelte-hello", text: "Svelte greets the host" },
  { renderer: "solid", factory: "solid", droplet: "solid-hello", text: "Solid greets the host" },
  { renderer: "lit", factory: "lit", droplet: "lit-hello", text: "Lit greets the host", copies: true },
];

const run = promisify(execFile);
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const root = here("../.tmp/installed");
const packages = here("../../../packages");

/** What a page may load from `node_modules` as it is: our packages and Vite's own client. */
const AS_IS = /\/node_modules\/(?:\.vite\/deps\/|@dropletsjs\/|(?:\.pnpm\/[^/]+\/node_modules\/)?vite\/dist\/client\/)/;

let browser: Browser | undefined;

type InstallInput = { project: string; path: string };

/** Installs `packages/<path>` as npm would: the packed files in a directory of its own, its dependencies next to it. */
async function install({ project, path }: InstallInput): Promise<void> {
  const source = join(packages, path);
  const { name, dependencies = {} } = JSON.parse(readFileSync(join(source, "package.json"), "utf8")) as {
    name: string;
    dependencies?: Record<string, string>;
  };
  const modules = join(project, "node_modules");
  const target = join(modules, name);
  mkdirSync(target, { recursive: true });
  const { stdout } = await run("pnpm", ["pack", "--json", "--config.ignore-scripts=true", "--pack-destination", target], { cwd: source });
  const { filename } = JSON.parse(stdout) as { filename: string };
  await run("tar", ["-xzf", filename, "-C", target, "--strip-components=1"]);
  rmSync(filename);
  for (const dependency of Object.keys(dependencies)) {
    const link = join(modules, dependency);
    if (existsSync(link)) continue;
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(realpathSync(join(source, "node_modules", dependency)), link, "dir");
  }
}

type WriteProjectInput = Installed & { project: string };

async function writeProject({ project, renderer, factory, droplet }: WriteProjectInput): Promise<void> {
  mkdirSync(project, { recursive: true });
  for (const path of ["package.json", "droplets.config.ts", "src/lib", `src/droplets/${droplet}`]) {
    cpSync(here(`fixture/${path}`), join(project, path), { recursive: true });
  }
  writeFileSync(
    join(project, "vite.config.ts"),
    `import { defineConfig } from "vite";
import { droplets } from "@dropletsjs/droplets/vite";
import { node } from "@dropletsjs/adapter-node";
import { ${factory} } from "@dropletsjs/renderer-${renderer}";

export default defineConfig({ plugins: [droplets({ adapter: node(), renderers: [${factory}()] })] });
`,
  );
  for (const path of ["droplets", "adapters/node", `renderers/${renderer}`]) await install({ project, path });
}

beforeAll(async () => {
  rmSync(root, { recursive: true, force: true });
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  rmSync(root, { recursive: true, force: true });
});

describe.each(RENDERERS)("vite dev with $renderer installed in node_modules", (installed) => {
  const { renderer, droplet, text, counts = true, copies = false } = installed;
  const project = join(root, renderer);
  let server: ChildProcess | undefined;
  let host: Server | undefined;
  let output = "";
  let origin = "";
  let hostUrl = "";

  async function waitForServer(): Promise<void> {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (server?.exitCode != null) throw new Error(`vite exited:\n${output}`);
      if (listensOn({ output, port: Number(new URL(origin).port) })) return;
      await new Promise((done) => setTimeout(done, 100));
    }
    throw new Error(`vite did not start:\n${output}`);
  }

  beforeAll(async () => {
    await writeProject({ ...installed, project });
    host = createServer((_request, response) => {
      void fetch(`${origin}/droplets/${droplet}`, { headers: { "x-droplet-location": hostUrl } })
        .then((answer) => answer.text())
        .then((fragment) =>
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><title>host</title>
<link rel="icon" href="data:,"><script type="module" src="${origin}/index.js"></script>${fragment}`),
        );
    });
    await new Promise<void>((done) => host?.listen(0, "localhost", done));
    hostUrl = `http://localhost:${(host.address() as AddressInfo).port}/`;
    await onFreePort({
      start: async (port) => {
        origin = `http://localhost:${port}`;
        output = "";
        server = spawn(here("../node_modules/.bin/vite"), ["--strictPort"], {
          cwd: project,
          stdio: ["ignore", "pipe", "pipe"],
          env: { ...process.env, DEV_MIXED_PORT: String(port), DEV_MIXED_HOST: new URL(hostUrl).origin },
        });
        server.stdout?.on("data", (chunk) => (output += chunk));
        server.stderr?.on("data", (chunk) => (output += chunk));
        await waitForServer();
      },
    });
  });

  afterAll(async () => {
    await stopServer({ child: server });
    host?.closeAllConnections();
    host?.close();
  });

  it("starts on a cold cache, keeps the server's markup and answers a click", async () => {
    const manifest = join(project, `node_modules/@dropletsjs/renderer-${renderer}/package.json`);
    expect(realpathSync(manifest), "the renderer is a directory, not a link").toBe(manifest);
    expect(await (await fetch(hostUrl)).text(), output.slice(-1_000)).toContain(text);

    const page = await browser!.newPage();
    const errors: string[] = [];
    const unbundled = new Set<string>();
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (!copies && pathname.includes("/node_modules/") && !AS_IS.test(pathname))
        unbundled.add(pathname.replace(/^.*\/node_modules\//, ""));
    });
    await page.goto(hostUrl);

    const element = page.locator(`[data-droplet="${droplet}"]`);
    const hydrated = await page
      .waitForFunction((id) => (document.querySelector(`[data-droplet="${id}"]`) as { _hydrated?: boolean } | null)?._hydrated, droplet, {
        timeout: 15_000,
      })
      .then(() => true)
      .catch(() => false);
    if (counts && hydrated) {
      const button = element.locator("button");
      await button.click();
      await expect
        .poll(() => button.textContent())
        .toBe("1")
        .catch(() => errors.push("the click did not count"));
    }
    expect({ errors, hydrated, unbundled: [...unbundled], text: await element.locator("[data-text]").allTextContents() }).toEqual({
      errors: [],
      hydrated: true,
      unbundled: [],
      text: [text],
    });
    expect(output).not.toContain("Failed to resolve dependency");
    await page.close();
  });
});
