import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";

/** A `vite-plugin-solid` that shows its options, and that its `config` hook ran. */
const PLUGIN = `export default (options) => ({
  name: "project-solid",
  enforce: "pre",
  api: options,
  config: () => ({ define: { FROM_PROJECT_PLUGIN: "true" } }),
});
`;

type FakeProjectInput = { solid?: string; hasPlugin?: boolean };

/** A project outside the workspace, where nothing above it has Solid, with only the packages named installed. */
export function fakeProject({ solid, hasPlugin = false }: FakeProjectInput): string {
  const root = mkdtempSync(join(tmpdir(), "droplets-solid-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const files: Record<string, string> = { "package.json": "{}" };
  if (solid) files["node_modules/solid-js/package.json"] = JSON.stringify({ name: "solid-js", version: solid });
  if (hasPlugin) {
    files["node_modules/vite-plugin-solid/package.json"] = JSON.stringify({
      name: "vite-plugin-solid",
      version: "2.11.0",
      exports: { types: "./index.d.ts", import: "./index.mjs", node: "./index.cjs" },
    });
    files["node_modules/vite-plugin-solid/index.mjs"] = PLUGIN;
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
