import { defineConfig } from "tsdown";
import { base, graphCheck } from "@dropletsjs/shared/tsdown";

export default defineConfig({
  ...base,
  entry: [
    "./src/index.ts",
    "./src/client-setup.ts",
    "./src/form.ts",
    "./src/solid-1/server.ts",
    "./src/solid-1/client.ts",
    "./src/solid-1/client-dev.ts",
    "./src/solid-2/server.ts",
    "./src/solid-2/client.ts",
    "./src/solid-2/client-dev.ts",
  ],
  plugins: [
    graphCheck({
      client: ["client-setup", "form", "solid-1/client", "solid-1/client-dev", "solid-2/client", "solid-2/client-dev"],
      server: ["index", "solid-version", "solid-1/server", "solid-2/server"],
    }),
  ],
});
