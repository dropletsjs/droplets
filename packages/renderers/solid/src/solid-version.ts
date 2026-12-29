/** Which Solid the project has installed, and the Vite plugin that compiles it. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { SOLID_NOT_INSTALLED, SOLID_PLUGIN_NOT_INSTALLED, SOLID_VERSION_UNSUPPORTED, dropletsError } from "@dropletsjs/droplets/errors";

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
export type InstalledSolid = { version: string; runtime: "solid-1" };

/** Throws without a `solid-js` in the project, and for a version this renderer has no runtime for. */
export function installedSolid({ root }: InstalledSolidInput): InstalledSolid {
  const manifest = findManifest({ root, name: "solid-js" });
  if (manifest === null) throw dropletsError({ message: SOLID_NOT_INSTALLED, params: { root } });
  const { version } = JSON.parse(readFileSync(manifest, "utf8")) as { version: string };
  if (!version.startsWith("1.")) throw dropletsError({ message: SOLID_VERSION_UNSUPPORTED, params: { version, root } });
  return { version, runtime: "solid-1" };
}

/** The ES module of the project's `vite-plugin-solid`; throws without one. */
export function compilePluginFile({ root }: InstalledSolidInput): string {
  const { version } = installedSolid({ root });
  const manifest = findManifest({ root, name: "vite-plugin-solid" });
  if (manifest === null) throw dropletsError({ message: SOLID_PLUGIN_NOT_INSTALLED, params: { version, root } });
  const pkg = JSON.parse(readFileSync(manifest, "utf8")) as { exports?: unknown; main?: string };
  return resolve(dirname(manifest), importEntry({ target: pkg.exports ?? pkg.main }) ?? "index.js");
}
