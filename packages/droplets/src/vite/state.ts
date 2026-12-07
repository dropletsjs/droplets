import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import type { ResolvedDevConfig, ResolvedDropletsConfig } from "../core/config.ts";
import { DEFAULTS, normalizeDropletsFolder } from "../core/config.ts";
import type { DropletEntry } from "../core/discover.ts";
import { fileExists } from "../core/fs.ts";
import { logger } from "../core/logger.ts";
import { entryClientPath } from "../core/paths.ts";
import type { DropletsAdapter } from "../adapters.ts";
import type { EnvState } from "../core/env.ts";
import { MODULE_FILE_MISNAMED, RENDERER_NOT_CONFIGURED } from "../errors/build.ts";
import { dropletsError } from "../errors/format.ts";
import { type DropletRenderer, MODULE_EXTENSIONS } from "../renderer.ts";
import type { ResolvedCss } from "./css.ts";
import { hostTokens, tokenNonce } from "../runtime/host-tokens.ts";

/**
 * Everything the individual plugins share. Filled in by the main plugin's
 * `config` hook, which runs before any other hook touches it.
 */
export type PluginState = {
  /** Short per-build token, appended to asset URLs as `?c=`. */
  buildHash: string;
  /**
   * The nonce of the location tokens this instance writes into server
   * bundles (see `hostTokens`). Per instance, so per environment of a build:
   * each bundle exports its own (`tokenNonce`) and the server reads it there.
   */
  tokenNonce: string;
  /** Vite's `publicDir`, absolute; `""` when it is turned off. */
  publicDir: string;
  root: string;
  /** Where `vite build` writes; `dist` unless the user changed `build.outDir`. */
  outDir: string;
  /** Absolute path of `droplets.config.ts`, or `null` when there is none. */
  configPath: string | null;
  /** Files `droplets.config.ts` imports; a change to any restarts the dev server. */
  configDependencies: string[];
  config: ResolvedDropletsConfig;
  /** `dev` of the config: what `vite dev` reads. */
  dev: ResolvedDevConfig;
  /** The plugin's `css` option, with defaults. */
  css: ResolvedCss;
  /**
   * Whether Tailwind runs, and whose plugin: the user's own `@tailwindcss/vite`,
   * or the one `css.tailwind` adds. Known once the config is resolved.
   */
  tailwind: { user: boolean; ours: boolean };
  /** Absolute path of the droplets folder. */
  dropletsRoot: string;
  /** Root-relative droplets folder, as Vite sees it: `/src/droplets`. */
  globRoot: string;
  /** Absolute path of the API folder. */
  apiRoot: string;
  /** Root-relative API folder, as Vite sees it: `/src/api`. */
  apiGlobRoot: string;
  /** Droplets found at config time; refreshed in dev as folders change. */
  entries: DropletEntry[];
  /** Where the entry client lives, for the virtual `/index.js` module. */
  entryClientPath: string;
  /** Decides the server bundle. Required for `vite build`; dev needs none. */
  adapter: DropletsAdapter | null;
  /** The UI engines, by the order given; each claims file extensions. */
  renderers: DropletRenderer[];
  /** `src/env.ts` and the values Vite loaded for the current mode. */
  env: EnvState;
  /**
   * The client build's externals, read from the user's Vite config, so dev
   * keeps the same imports out of droplet modules. `null` when there are none.
   */
  clientExternal: ((id: string, importer?: string) => boolean) | null;
  /**
   * Bare imports actually left external: seen in dev, or found in the client
   * bundle at build. Together with the named ones, the `externals` list.
   */
  seenExternals: Set<string>;
  /** Plain names from the external option, known before anything is built. */
  namedExternals: string[];
  /** The dev tool's browser module, as a URL Vite serves; set by `dropletsDevtools()`. */
  devToolUrl: string | null;
  /** Under `vite dev`: each project file `src/hooks.ts` reaches, to the file that imports it (see `hooksChain`). */
  hooksImporters: Map<string, string>;
};

export function createBuildHash(): string {
  return randomBytes(4).toString("hex").slice(0, 6);
}

/** A state object with placeholders, to be completed by the `config` hook. */
export function createInitialState(): PluginState {
  return {
    buildHash: createBuildHash(),
    tokenNonce: tokenNonce(),
    publicDir: "",
    root: process.cwd(),
    outDir: resolve(process.cwd(), "dist"),
    configPath: null,
    configDependencies: [],
    config: {
      dropletsFolder: "src/droplets",
      apiFolder: "src/api",
      health: "/health",
      importMap: { path: "/importmap", auto: true },
      warnImportMap: true,
      element: "djs-droplet",
      trustedOrigins: [],
      fragmentCacheControl: DEFAULTS.fragmentCacheControl,
      fragmentDataEncoding: DEFAULTS.fragmentDataEncoding,
      publicCacheControl: DEFAULTS.publicCacheControl,
      csrf: { checkOrigin: true },
      limits: { ...DEFAULTS.limits },
      render: { ...DEFAULTS.render },
      server: { port: 8000 },
      errorFormat: "agent",
    },
    dev: { server: { port: 5173 }, strategy: "hmr", injectTool: false },
    css: { scoped: true, tailwind: false, twPreflight: true },
    tailwind: { user: false, ours: false },
    dropletsRoot: resolve(process.cwd(), "src/droplets"),
    globRoot: "/src/droplets",
    apiRoot: resolve(process.cwd(), "src/api"),
    apiGlobRoot: "/src/api",
    entries: [],
    entryClientPath,
    adapter: null,
    renderers: [],
    env: { path: null, declaration: {}, values: {}, dependencies: [] },
    clientExternal: null,
    seenExternals: new Set(),
    namedExternals: [],
    devToolUrl: null,
    hooksImporters: new Map(),
  };
}

/** Every file suffix a configured renderer handles. */
export function rendererExtensions(state: PluginState): string[] {
  return state.renderers.flatMap((renderer) => renderer.extensions);
}

type RendererNamedInput = { renderers: readonly DropletRenderer[]; name: string };

/** The renderer by name, or a clear error for a stale registry. */
export function rendererNamed({ renderers, name }: RendererNamedInput): DropletRenderer {
  const renderer = renderers.find((r) => r.name === name);
  if (!renderer) throw dropletsError({ message: RENDERER_NOT_CONFIGURED, params: { name } });
  return renderer;
}

/** What `importmap` receives as `externals`: sorted, without duplicates. */
export function externalsList(state: PluginState): string[] {
  return [...new Set([...state.namedExternals, ...state.seenExternals])].sort();
}

type ApplyConfigInput = { state: PluginState; root: string; config: ResolvedDropletsConfig };

/** Recomputes the folder-derived fields after the config has been resolved. */
export function applyConfig({ state, root, config }: ApplyConfigInput): void {
  const folder = normalizeDropletsFolder({ folder: config.dropletsFolder });
  state.root = root;
  state.config = { ...config, buildHash: state.buildHash };
  state.dropletsRoot = resolve(root, folder);
  state.globRoot = `/${folder}`;
  state.apiRoot = resolve(root, config.apiFolder);
  state.apiGlobRoot = `/${config.apiFolder}`;
}

/** `src/hooks.server.ts`, then `.js`; where `handle` lives. */
export const HOOKS_FILES = MODULE_EXTENSIONS.map((extension) => `src/hooks.server${extension}`);
/**
 * `src/hooks.ts`, then `.js`; where `transport` lives, imported by the
 * server registry and by `/index.js`.
 */
export const UNIVERSAL_HOOKS_FILES = MODULE_EXTENSIONS.map((extension) => `src/hooks${extension}`);
/**
 * `src/hooks.client.ts`, or another JavaScript or TypeScript extension;
 * where `init` lives, run by `/index.js` before any droplet starts.
 */
export const CLIENT_HOOKS_FILES = ["src/hooks.client.ts", "src/hooks.client.mts", "src/hooks.client.js", "src/hooks.client.mjs"];
/** Where `importmap` lives, next to the hooks. */
export const IMPORTMAP_FILES = MODULE_EXTENSIONS.map((extension) => `src/importmap.server${extension}`);

/** Extensions a module found by name is never looked up with; one spelled so is warned about. */
const MISNAMED_EXTENSIONS = [".mts", ".mjs", ".cts", ".cjs"];

/** The files already warned about, so the next environment's build stays quiet. */
const misnamedWarned = new Set<string>();

export type WarnMisnamedModulesInput = { root: string };

/** Warns once about a `hooks`, `hooks.server` or `importmap.server` file core does not load, naming the names it does. */
export async function warnMisnamedModules({ root }: WarnMisnamedModulesInput): Promise<void> {
  for (const [name, files] of [
    ["src/hooks", UNIVERSAL_HOOKS_FILES],
    ["src/hooks.server", HOOKS_FILES],
    ["src/importmap.server", IMPORTMAP_FILES],
  ] as const) {
    for (const file of MISNAMED_EXTENSIONS.map((extension) => `${name}${extension}`)) {
      if (!(await fileExists({ path: resolve(root, file) }))) continue;
      if (misnamedWarned.has(resolve(root, file))) continue;
      misnamedWarned.add(resolve(root, file));
      logger.report({ message: MODULE_FILE_MISNAMED, params: { names: files.join(" or ") }, file });
    }
  }
}

type BundleLocationInput = { state: PluginState; isBuilding: boolean };

/**
 * What a server bundle writes for this server's location: `location` of
 * the config in a build, else the instance's location token, which every
 * fragment and its data get replaced per request. `vite dev` always takes
 * the token.
 */
export function bundleLocation({ state, isBuilding }: BundleLocationInput): string {
  return isBuilding && state.config.location !== undefined ? state.config.location : hostTokens({ nonce: state.tokenNonce }).location;
}

type IsFixedInput = { state: PluginState; isBuilding: boolean };

/**
 * Whether the build fixes both `location` and `host`: the server bundle
 * then holds no token, and nothing replaces one per request.
 */
export function isFixed({ state, isBuilding }: IsFixedInput): boolean {
  return isBuilding && state.config.location !== undefined && state.config.host !== undefined;
}
