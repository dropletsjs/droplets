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
 * component, of the Solid the project has installed: 2, or 1.9. The project's
 * `@solidjs/vite-plugin` (`vite-plugin-solid` for 1.9) compiles them per Vite
 * environment: SSR output wherever the environment's consumer is the server
 * (the `ssr` and `server` builds, the dev server's SSR runner) and
 * hydratable DOM output in the browser environment. Flags are named
 * exports of the component file: `export const prerender = true`. The
 * `children` prop is a JSX element that renders the children marker:
 * `<div>{props.children}</div>`.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Plugin } from "vite";
import type { DropletRenderer } from "@dropletsjs/droplets";
import { SOLID_PLUGIN_UNSUPPORTED, dropletsError } from "@dropletsjs/droplets/errors";
import { compilePluginFile, type InstalledSolid, installedSolid } from "./solid-version.ts";

// Each type below exists for one of the two Solids. JSDoc comments, so that they stay in the `.d.ts`.
// biome-ignore lint/suspicious/noTsIgnore: `@ts-expect-error` fails where the package is installed.
/** @ts-ignore Solid 1.9's: `any` with Solid 2, which has no `JSX` in `solid-js`. */
type Solid1Element = import("solid-js").JSX.Element;
// biome-ignore lint/suspicious/noTsIgnore: as above.
/** @ts-ignore Solid 2's: `any` with Solid 1.9. */
type Solid2Element = import("solid-js").Element;
type IsAny<T> = 0 extends 1 & T ? true : false;
type SolidElement = IsAny<Solid2Element> extends true ? Solid1Element : Solid2Element;

/** The props of `+droplet.tsx`: `data` from the loads (a promise when mounted, the value when hydrated) and the host's `children`. */
export type DropletProps<Data = unknown, Form = unknown> = {
  data: Data | Promise<Data>;
  /** After a form action, what it returned or `fail()`ed with; absent otherwise. */
  form?: Form;
  children?: SolidElement;
};

/** The props of `+error.tsx`: the error out of `handleError` and the host's `children`. */
export type DropletErrorProps<Err = unknown> = { error: Err; children?: SolidElement };

// biome-ignore lint/suspicious/noTsIgnore: as above.
/** @ts-ignore vite-plugin-solid is an optional peer: `any` in a project without it. */
type Solid1CompileOptions = Partial<import("vite-plugin-solid").Options>;
// biome-ignore lint/suspicious/noTsIgnore: as above.
/** @ts-ignore @solidjs/vite-plugin is an optional peer: `any` in a project without it. */
type Solid2CompileOptions = Partial<import("@solidjs/vite-plugin").Options>;
type CompileOptions = IsAny<Solid2CompileOptions> extends true ? Solid1CompileOptions : Solid2CompileOptions;

export type SolidRendererOptions = {
  /**
   * Set to `false` to add the compile plugin (`@solidjs/vite-plugin`, or
   * `vite-plugin-solid` for Solid 1.9) to your Vite config yourself.
   * Droplets need hydratable components, so give it
   * `solid: { hydratable: true }` (Solid 1.9: `ssr: true`).
   */
  plugin?: boolean;
  /**
   * Options passed to the compile plugin. `ssr` and `solid.hydratable` are
   * the renderer's: the server markup is always hydratable.
   */
  vitePlugin?: CompileOptions;
};

// `src/` and `dist/` both sit directly under the package root.
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

type PluginOptions = Record<string, unknown> & { solid?: Record<string, unknown> };
type LoadCompilePluginInput = { root: string; options: PluginOptions };

async function loadCompilePlugin({ root, options }: LoadCompilePluginInput): Promise<Plugin[]> {
  const { href } = pathToFileURL(compilePluginFile({ root }));
  const { default: solidPlugin } = (await import(href)) as { default: (options: PluginOptions) => Plugin | Plugin[] };
  return [solidPlugin(options)].flat();
}

type CompileOptionsInput = { runtime: InstalledSolid["runtime"]; options: PluginOptions };

/**
 * With `ssr: true`, Solid 2's plugin also takes over an app's build (its
 * order, a chunk for each dynamic import) for a manifest droplets don't use:
 * `hydratable` alone gives the same components.
 */
function compileOptions({ runtime, options }: CompileOptionsInput): PluginOptions {
  return runtime === "solid-1" ? { ...options, ssr: true } : { ...options, ssr: false, solid: { ...options.solid, hydratable: true } };
}

/**
 * Solid 2's plugin restarts the page for a server file it does not find in
 * the browser's graph (a load), which is core's to refresh in place.
 */
function inBrowserOnly(hook: Plugin["hotUpdate"]): Plugin["hotUpdate"] {
  const handler = typeof hook === "function" ? hook : hook?.handler;
  return function (options) {
    return this.environment.name === "client" ? handler?.call(this, options) : undefined;
  };
}

type BecomeInput = { plugin: Plugin; part: Plugin | undefined };

/** `plugin` with every hook of `part` but `config`, which is returned: Vite has started on those by now. */
function become({ plugin, part }: BecomeInput): Extract<Plugin["config"], (...args: never) => unknown> | undefined {
  if (!part) return undefined;
  const { config, enforce: _enforce, apply: _apply, ...hooks } = part;
  Object.assign(plugin, hooks);
  return typeof config === "function" ? config : config?.handler;
}

type RuntimeFileInput = { file: string };

/** The Solid renderer, for `droplets({ renderers: [solid()] })`. */
export function solid(options: SolidRendererOptions = {}): DropletRenderer {
  // Core checks the paths before Vite says where the project is: the `config` hook sets the project's own.
  let runtime: InstalledSolid["runtime"] = "solid-2";

  function runtimeFile({ file }: RuntimeFileInput): string {
    return resolve(packageRoot, "dist", runtime, file);
  }

  return {
    name: "solid",
    extensions: [".tsx", ".jsx"],
    packages: ["solid-js", "@solidjs/web", "@dropletsjs/renderer-solid"],
    componentTypes: "@dropletsjs/renderer-solid",
    plugins: (scope) => {
      // With React next to it, core says which `.tsx` modules are Solid's.
      const pluginOptions: PluginOptions = {
        ...(options.vitePlugin as PluginOptions | undefined),
        ...(scope.include ? { include: scope.include } : {}),
      };
      let compile: Plugin[] | undefined;
      // The root is known only in `config`, and Vite takes no more plugins by
      // then: these become the parts of the project's compile plugin.
      const boundaries: Plugin = { name: "droplets:solid-boundaries", enforce: "pre" };
      const cssModules: Plugin = { name: "droplets:solid-css-modules", enforce: "post", apply: "build" };
      const plugin: Plugin = {
        name: "droplets:solid",
        // Before core's own `config`, which reads the paths below.
        enforce: "pre",
        async config(userConfig, env) {
          const root = resolve(userConfig.root ?? process.cwd());
          ({ runtime } = installedSolid({ root }));
          if (options.plugin === false) return undefined;
          compile ??= await loadCompilePlugin({ root, options: compileOptions({ runtime, options: pluginOptions }) });
          if (runtime === "solid-1") return become({ plugin, part: compile[0] })?.call(this, userConfig, env);
          const part = ({ name }: { name: string }) => compile?.find((one) => one.name === name);
          if (!part({ name: "solid" })) throw dropletsError({ message: SOLID_PLUGIN_UNSUPPORTED, params: { root } });
          become({ plugin: boundaries, part: part({ name: "solid:boundary-modules" }) });
          become({ plugin: cssModules, part: part({ name: "solid:css-module-classes" }) });
          const config = become({ plugin, part: part({ name: "solid" }) });
          if (plugin.hotUpdate) plugin.hotUpdate = inBrowserOnly(plugin.hotUpdate);
          return config?.call(this, userConfig, env);
        },
      };
      return [boundaries, plugin, cssModules];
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
