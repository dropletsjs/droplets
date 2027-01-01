import { rendererTests } from "@dropletsjs/shared/vitest";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, mergeConfig } from "vitest/config";

export default mergeConfig(
  rendererTests,
  defineConfig({
    // `test/form.svelte.test.ts` mounts the components of `test/fixtures/form`.
    plugins: [svelte({ configFile: false, compilerOptions: { runes: true } })],
    // Svelte's browser build: without it `mount` is the server's, which throws.
    resolve: { conditions: ["browser"] },
  }),
);
