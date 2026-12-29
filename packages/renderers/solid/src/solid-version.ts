/** Which Solid the project has installed, and the Vite plugin that compiles it. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  SOLID_NOT_INSTALLED,
  SOLID_PLUGIN_NOT_INSTALLED,
  SOLID_VERSION_UNSUPPORTED,
  SOLID_WEB_NOT_INSTALLED,
  dropletsError,
} from "@dropletsjs/droplets/errors";

type FindManifestInput = { root: string; name: string };

/**
 * The `package.json` of `name` in the nearest `node_modules` the project
 * resolves from. Not `require.resolve`: it falls back to `NODE_PATH`, where
 * pnpm's bins put every package of the workspace, declared or not.
 */
function findManifest({ root, name }: FindManifestInput): string | null {
  for (let dir = root; ; dir = dirname(dir)) {
    const manifest = join(dir, "node_modules", name, "package.json");
    if (existsSync(manifest)) return manifest;
    if (dirname(dir) === dir) return null;
  }
}

type ImportEntryInput = { target: unknown };

/** The file `exports` gives an `import`: the first condition that holds, in the package's order, as Node picks it. */
function importEntry({ target }: ImportEntryInput): string | undefined {
  if (typeof target === "string") return target;
  if (typeof target !== "object" || target === null) return undefined;
  for (const [condition, value] of Object.entries(target)) {
    if (![".", "node", "import", "default"].includes(condition)) continue;
    const entry = importEntry({ target: value });
    if (entry !== undefined) return entry;
  }
  return undefined;
}

type InstalledSolidInput = { root: string };

/** The project's `solid-js`, and the folder of `dist/` that holds the runtime for it. */
export type InstalledSolid = { version: string; runtime: "solid-1" | "solid-2" };

/** By major version of `solid-js`. */
const RUNTIMES: ReadonlyMap<string, InstalledSolid["runtime"]> = new Map([
  ["1", "solid-1"],
  ["2", "solid-2"],
]);

const COMPILE_PLUGINS = {
  "solid-1": { plugin: "vite-plugin-solid", range: "^2.11.0" },
  "solid-2": { plugin: "@solidjs/vite-plugin", range: "^3.0.0" },
} as const satisfies Record<InstalledSolid["runtime"], { plugin: string; range: string }>;

/** Throws without a `solid-js` in the project (for Solid 2, without `@solidjs/web`), and for a version this renderer has no runtime for. */
export function installedSolid({ root }: InstalledSolidInput): InstalledSolid {
  const manifest = findManifest({ root, name: "solid-js" });
  if (manifest === null) throw dropletsError({ message: SOLID_NOT_INSTALLED, params: { root } });
  const { version } = JSON.parse(readFileSync(manifest, "utf8")) as { version: string };
  const runtime = RUNTIMES.get(version.split(".", 1)[0] ?? "");
  if (runtime === undefined) throw dropletsError({ message: SOLID_VERSION_UNSUPPORTED, params: { version, root } });
  if (runtime === "solid-2" && findManifest({ root, name: "@solidjs/web" }) === null) {
    throw dropletsError({ message: SOLID_WEB_NOT_INSTALLED, params: { version, root } });
  }
  return { version, runtime };
}

/** The ES module of the Vite plugin that compiles the project's Solid; throws without one. */
export function compilePluginFile({ root }: InstalledSolidInput): string {
  const { version, runtime } = installedSolid({ root });
  const { plugin, range } = COMPILE_PLUGINS[runtime];
  const manifest = findManifest({ root, name: plugin });
  if (manifest === null) throw dropletsError({ message: SOLID_PLUGIN_NOT_INSTALLED, params: { version, root, plugin, range } });
  const pkg = JSON.parse(readFileSync(manifest, "utf8")) as { exports?: unknown; main?: string };
  return resolve(dirname(manifest), importEntry({ target: pkg.exports ?? pkg.main }) ?? "index.js");
}
