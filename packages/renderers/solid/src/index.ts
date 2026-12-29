/**
 * `@dropletsjs/renderer-solid`: the Solid renderer.
 *
 * ```ts
 * // vite.config.ts
 * import { droplets } from "@dropletsjs/droplets/vite";
 * import { node } from "@dropletsjs/adapter-node";
 * import { solid } from "@dropletsjs/renderer-solid";
 *
 * export default defineConfig({ plugins: [droplets({ adapter: node(), renderers: [solid()] })] });
 * ```
 *
 * `+droplet.tsx` and `+error.tsx` (or `.jsx`) default-export a Solid
 * component. The project's `vite-plugin-solid` compiles them per Vite environment: SSR
 * output wherever the environment's consumer is the server (the `ssr` and
 * `server` builds, the dev server's SSR runner) and hydratable DOM output in
 * the browser environment, always with `hydratable: true`. Flags are named
 * exports of the component file: `export const prerender = true`. The
 * `children` prop is a JSX element that renders the children marker:
 * `<div>{props.children}</div>`.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Plugin } from "vite";
import type { DropletRenderer } from "@dropletsjs/droplets";
import type { JSX } from "solid-js";
import { compilePluginFile, type InstalledSolid, installedSolid } from "./solid-version.ts";

/** The props of `+droplet.tsx`: `data` from the loads (a promise when mounted, the value when hydrated) and the host's `children`. */
export type DropletProps<Data = unknown, Form = unknown> = {
  data: Data | Promise<Data>;
  /** After a form action, what it returned or `fail()`ed with; absent otherwise. */
  form?: Form;
  children?: JSX.Element;
};

/** The props of `+error.tsx`: the error out of `handleError` and the host's `children`. */
export type DropletErrorProps<Err = unknown> = { error: Err; children?: JSX.Element };

// biome-ignore lint/suspicious/noTsIgnore: `@ts-expect-error` fails where the package is installed.
/** @ts-ignore vite-plugin-solid is an optional peer: `any` in a project without it. */
type CompileOptions = Partial<import("vite-plugin-solid").Options>;

export type SolidRendererOptions = {
  /**
   * Set to `false` to add `vite-plugin-solid` to your Vite config yourself.
   * Droplets need `ssr: true`, so that components compile to SSR output in
   * server environments and to hydratable DOM output in the browser one.
   */
  plugin?: boolean;
  /**
   * Options passed to `vite-plugin-solid`. `ssr` is always `true`; keep
   * `solid.hydratable` at its default, or the server markup cannot be
   * hydrated.
   */
  vitePlugin?: CompileOptions;
};

// `src/` and `dist/` both sit directly under the package root.
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

type LoadCompilePluginInput = { root: string; options: CompileOptions };

async function loadCompilePlugin({ root, options }: LoadCompilePluginInput): Promise<Plugin> {
  const { href } = pathToFileURL(compilePluginFile({ root }));
  const { default: solidPlugin } = (await import(href)) as { default: (options: CompileOptions) => Plugin };
  return solidPlugin(options);
}

type RuntimeFileInput = { file: string };

/** The Solid renderer, for `droplets({ renderers: [solid()] })`. */
export function solid(options: SolidRendererOptions = {}): DropletRenderer {
  // Core checks the paths before Vite says where the project is: the `config` hook sets the project's own.
  let runtime: InstalledSolid["runtime"] = "solid-1";

  function runtimeFile({ file }: RuntimeFileInput): string {
    return resolve(packageRoot, "dist", runtime, file);
  }

  return {
    name: "solid",
    extensions: [".tsx", ".jsx"],
    packages: ["solid-js", "@dropletsjs/renderer-solid"],
    componentTypes: "@dropletsjs/renderer-solid",
    plugins: (scope) => {
      // With React next to it, core says which `.tsx` modules are Solid's.
      const pluginOptions: CompileOptions = {
        ...options.vitePlugin,
        ssr: true,
        ...(scope.include ? { include: scope.include } : {}),
      };
      let compile: Plugin | undefined;
      const plugin: Plugin = {
        name: "droplets:solid",
        // Before core's own `config`, which reads the paths below.
        enforce: "pre",
        async config(userConfig, env) {
          const root = resolve(userConfig.root ?? process.cwd());
          ({ runtime } = installedSolid({ root }));
          if (options.plugin === false) return undefined;
          compile ??= await loadCompilePlugin({ root, options: pluginOptions });
          const { config, ...hooks } = compile;
          // The root is known only here, and Vite takes no more plugins by
          // now: this one becomes the project's vite-plugin-solid.
          Object.assign(plugin, hooks);
          const handler = typeof config === "function" ? config : config?.handler;
          return handler?.call(this, userConfig, env);
        },
      };
      return [plugin];
    },
    get server() {
      return runtimeFile({ file: "server.js" });
    },
    get client() {
      return runtimeFile({ file: "client.js" });
    },
    get clientDev() {
      return runtimeFile({ file: "client-dev.js" });
    },
    // Solid's hydration state (`window._$HY`), defined once per page.
    clientSetup: resolve(packageRoot, "dist/client-setup.js"),
  };
}
