import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import compile from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";
import { happyDom } from "@dropletsjs/shared/vitest";

const require = createRequire(import.meta.url);
// The browser builds of Solid, for the client module's unit tests: under
// Node, `@solidjs/web` resolves to the server build, where `hydrate` and
// `render` are not supported. The development ones, for their checks; the
// conformance suite runs the production ones. By path: `exports` names no
// build, only conditions.
const buildOf = (name: string, file: string) => join(dirname(require.resolve(name)), file);
const solidBrowser = buildOf("solid-js", "solid.dev.js");
const solidWebBrowser = buildOf("@solidjs/web", "web.dev.js");
// What a production server runs: under vitest `node` finds the development builds.
const solidServer = buildOf("solid-js", "server.js");
const solidWebServer = buildOf("@solidjs/web", "server.js");
// The tests' own components, compiled as the renderer compiles a droplet's.
const components = () => compile({ ssr: false, solid: { hydratable: true } });

export default defineConfig({
  test: {
    testTimeout: 60_000,
    projects: [
      {
        // The factory, the project's Solid, the Vite plugin per environment and the server module.
        test: {
          name: "node",
          include: ["test/index.test.ts", "test/solid-version.test.ts", "test/form-server.test.ts", "test/solid-2/server.test.tsx"],
          environment: "node",
        },
        plugins: [components()],
      },
      {
        test: {
          name: "production",
          include: ["test/solid-2/server-production.test.tsx"],
          environment: "node",
          server: { deps: { inline: [/solid-js/, /@solidjs/] } },
        },
        plugins: [components()],
        resolve: {
          alias: [
            { find: /^@solidjs\/web$/, replacement: solidWebServer },
            { find: /^solid-js$/, replacement: solidServer },
          ],
        },
      },
      {
        test: {
          name: "client",
          include: ["test/form.test.tsx", "test/solid-2/client.test.tsx", "test/solid-2/hydration.test.tsx"],
          ...happyDom,
          server: { deps: { inline: [/solid-js/, /@solidjs/] } },
        },
        plugins: [components()],
        resolve: {
          alias: [
            { find: /^@solidjs\/web$/, replacement: solidWebBrowser },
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
