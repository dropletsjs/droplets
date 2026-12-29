import { existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type PluginOption, resolveConfig, type ResolvedConfig, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { validateRenderers, type DropletRenderer } from "@dropletsjs/droplets";
import { droplets, readExportedFlags } from "@dropletsjs/droplets/vite";
import { solid, type SolidRendererOptions } from "../src/index.ts";
import { fakeProject } from "./fake-project.ts";

const fixture = resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/app");

describe("solid()", () => {
  it("claims .tsx and .jsx and points at its built modules", () => {
    const renderer = solid();
    expect(renderer.name).toBe("solid");
    expect(renderer.extensions).toEqual([".tsx", ".jsx"]);
    const byExtension = validateRenderers([renderer]);
    expect(byExtension.get(".tsx")).toEqual([renderer]);
    expect(byExtension.get(".jsx")).toEqual([renderer]);
    expect(renderer.server).toMatch(/[\\/]dist[\\/]solid-2[\\/]server\.js$/);
    expect(renderer.client).toMatch(/[\\/]dist[\\/]solid-2[\\/]client\.js$/);
    expect(renderer.clientSetup).toMatch(/[\\/]dist[\\/]client-setup\.js$/);
    expect(existsSync(renderer.server), "build the package first").toBe(true);
    expect(existsSync(renderer.client)).toBe(true);
    expect(existsSync(renderer.clientSetup ?? expect.unreachable("clientSetup"))).toBe(true);
    expect(renderer.packages).toEqual(["solid-js", "@solidjs/web", "@dropletsjs/renderer-solid"]);
    expect((renderer.plugins as (scope: object) => unknown[])({})).toHaveLength(3);
  });

  it("reads flags from the component's named exports with the default reader", () => {
    const source = `import { createSignal } from "solid-js";\nexport const ssr = false;\nexport const prerender = true;\nexport default () => <p />;\n`;
    expect(readExportedFlags(source, "x", "tsx")).toEqual({ ssr: false, prerender: true });
  });
});

describe("solid(), in the project Vite serves", () => {
  type ResolveInput = { root: string; options?: SolidRendererOptions; renderer?: DropletRenderer };

  // The tests' own folder has Solid 2 and its plugin: only the root tells them apart.
  function resolveProject({ root, options, renderer = solid(options) }: ResolveInput): Promise<ResolvedConfig> {
    return resolveConfig({ root, configFile: false, logLevel: "silent", plugins: [droplets({ renderers: [renderer] })] }, "serve");
  }

  it("runs the vite-plugin-solid of Vite's root for Solid 1.9, always with ssr, and its 1.x runtime", async () => {
    const root = fakeProject({ solid: "1.9.4", hasPlugin: true });
    const renderer = solid({ vitePlugin: { dev: false, ssr: false } });
    const config = await resolveProject({ root, renderer });
    expect(config.plugins.find((plugin) => plugin.name === "project-solid")?.api).toEqual({ dev: false, ssr: true });
    expect(config.define).toMatchObject({ FROM_PROJECT_PLUGIN: "true" });
    for (const file of [renderer.server, renderer.client, renderer.clientDev]) expect(file).toMatch(/[\\/]dist[\\/]solid-1[\\/]/);
  });

  it("runs the parts of @solidjs/vite-plugin that compile for Solid 2, always hydratable, and none of its others", async () => {
    const root = fakeProject({ solid: "2.0.0", hasPlugin: true });
    const renderer = solid({ vitePlugin: { dev: false, ssr: true, solid: { hydratable: false, delegateEvents: false } } });
    const config = await resolveProject({ root, renderer });
    const names = config.plugins.map((plugin) => plugin.name).filter((name) => /solid/.test(name));
    // `solid:css-module-classes` is a build's.
    expect(names).toEqual(["solid:boundary-modules", "solid"]);
    expect(config.plugins.find((plugin) => plugin.name === "solid")?.api).toEqual({
      dev: false,
      ssr: false,
      solid: { hydratable: true, delegateEvents: false },
    });
    expect(config.define).toMatchObject({ RAN_solid: "true" });
    expect(config.define).not.toHaveProperty("RAN_tracks");
    for (const file of [renderer.server, renderer.client, renderer.clientDev]) expect(file).toMatch(/[\\/]dist[\\/]solid-2[\\/]/);
  });

  it("refuses the Solid of Vite's root, whatever the working directory has", async () => {
    await expect(resolveProject({ root: fakeProject({ solid: "3.0.0" }) })).rejects.toMatchObject({ code: "solid-version-unsupported" });
    await expect(resolveProject({ root: fakeProject({ solid: "2.0.0", hasWeb: false }) })).rejects.toMatchObject({
      code: "solid-web-not-installed",
    });
    await expect(resolveProject({ root: fakeProject({ solid: "2.0.0" }) })).rejects.toMatchObject({ code: "solid-plugin-not-installed" });
    await expect(resolveProject({ root: fakeProject({}) })).rejects.toMatchObject({ code: "solid-not-installed" });
    await expect(resolveProject({ root: fakeProject({ solid: "1.9.4" }) })).rejects.toMatchObject({ code: "solid-plugin-not-installed" });
  });

  it("refuses a @solidjs/vite-plugin without the part that compiles", async () => {
    const root = fakeProject({ solid: "2.0.0", hasPlugin: true });
    writeFileSync(join(root, "node_modules/@solidjs/vite-plugin/index.mjs"), `export default () => [{ name: "solid:renamed" }];`);
    await expect(resolveProject({ root })).rejects.toMatchObject({ code: "solid-plugin-unsupported" });
  });

  it("starts from a working directory without Solid, as `vite <root>` may", async () => {
    const elsewhere = vi.spyOn(process, "cwd").mockReturnValue(fakeProject({}));
    try {
      const config = await resolveProject({ root: fakeProject({ solid: "1.9.4", hasPlugin: true }) });
      expect(config.plugins.map((plugin) => plugin.name)).toContain("project-solid");
    } finally {
      elsewhere.mockRestore();
    }
  });

  it("asks for solid-js alone with plugin: false, and adds no compile plugin", async () => {
    const options = { plugin: false };
    const config = await resolveProject({ root: fakeProject({ solid: "1.9.4", hasPlugin: true }), options });
    expect(config.plugins.filter((plugin) => /solid/.test(plugin.name)).map((plugin) => plugin.name)).toEqual([
      "droplets:solid-boundaries",
      "droplets:solid",
    ]);
    await expect(resolveProject({ root: fakeProject({ solid: "1.9.4" }), options })).resolves.toBeDefined();
    await expect(resolveProject({ root: fakeProject({}), options })).rejects.toMatchObject({ code: "solid-not-installed" });
    await expect(resolveProject({ root: fakeProject({ solid: "2.0.0" }), options })).resolves.toBeDefined();
    await expect(resolveProject({ root: fakeProject({ solid: "3.0.0" }), options })).rejects.toMatchObject({
      code: "solid-version-unsupported",
    });
  });
});

describe("the Vite plugin, per environment", () => {
  let server: ViteDevServer;
  const component = resolve(fixture, "src/droplets/hello/+droplet.tsx");

  beforeAll(async () => {
    server = await createServer({
      root: fixture,
      configFile: false,
      logLevel: "silent",
      server: { middlewareMode: true, hmr: false },
      plugins: (solid().plugins as (scope: object) => PluginOption[])({}),
      // Like core's builds: the browser bundle and two server-side bundles.
      environments: { ssr: { consumer: "server" }, server: { consumer: "server" } },
    });
  });

  afterAll(async () => {
    await server.close();
  });

  type CompileInput = { environment: string };

  async function compile({ environment }: CompileInput): Promise<string> {
    const result = await (server.environments[environment] ?? expect.unreachable(environment)).transformRequest(component);
    expect(result, environment).toBeTruthy();
    return (result ?? expect.unreachable(environment)).code;
  }

  it("compiles SSR output, keyed for hydration, where the consumer is the server", async () => {
    for (const environment of ["ssr", "server"]) {
      const code = await compile({ environment });
      expect(code, environment).toMatch(/ssrHydrationKey/);
      expect(code, environment).not.toMatch(/getNextElement|template\(/);
    }
  });

  it("compiles hydratable DOM output for the browser", async () => {
    const code = await compile({ environment: "client" });
    expect(code).toMatch(/getNextElement/);
    expect(code).toMatch(/runHydrationEvents/);
    expect(code).not.toMatch(/ssrHydrationKey/);
  });
});
