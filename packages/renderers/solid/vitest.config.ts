import { createRequire } from "node:module";
import { defineConfig } from "vitest/config";
import { happyDom } from "@dropletsjs/shared/vitest";

const require = createRequire(import.meta.url);
// The browser builds of Solid, for the client module's unit tests: under
// Node, `solid-js/web` resolves to the server build, where `hydrate` and
// `render` are not supported.
const solidBrowser = require.resolve("solid-js/dist/solid.js");
const solidWebBrowser = require.resolve("solid-js/web/dist/web.js");

export default defineConfig({
  test: {
    testTimeout: 60_000,
    projects: [
      {
        // The factory, the project's Solid, the Vite plugin per environment and the server module.
        test: {
          name: "node",
          include: ["test/index.test.ts", "test/solid-version.test.ts", "test/solid-1/server.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "client",
          include: ["test/solid-1/client.test.ts"],
          ...happyDom,
          server: { deps: { inline: [/solid-js/] } },
        },
        resolve: {
          alias: [
            { find: /^solid-js\/web$/, replacement: solidWebBrowser },
            { find: /^solid-js$/, replacement: solidBrowser },
          ],
        },
      },
      {
        // The built bundles are self-contained: Solid is inside them.
        test: { name: "conformance", include: ["test/conformance.test.ts"], ...happyDom },
      },
    ],
  },
});
