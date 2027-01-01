/**
 * `@dropletsjs/renderer-vue`: the Vue 3 renderer.
 *
 * ```ts
 * // vite.config.ts
 * import { droplets } from "@dropletsjs/droplets/vite";
 * import { node } from "@dropletsjs/adapter-node";
 * import { vue } from "@dropletsjs/renderer-vue";
 *
 * export default defineConfig({ plugins: [droplets({ adapter: node(), renderers: [vue()] })] });
 * ```
 *
 * `+droplet.vue` and `+error.vue` are single-file components compiled by
 * `@vitejs/plugin-vue`. Flags come from a plain `<script>` block next to
 * `<script setup>`: `export const prerender = true` (both blocks must share
 * their `lang`). The component declares `data` (droplet) or `error` (error
 * page) with `defineProps`, and renders the host's content with
 * `<DropletChildren />` from `@dropletsjs/renderer-vue/children`.
 * Error pages compile in plugin-vue's custom-element mode, so their
 * `<style>` blocks are inlined and travel with their markup.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vuePlugin, { type Options } from "@vitejs/plugin-vue";
import type { DropletRenderer } from "@dropletsjs/droplets";
import type { Plugin } from "vite";
import { readFlags } from "./flags.ts";

/** The props of `+droplet.vue`: `data` from the loads (a promise when mounted, the value when hydrated). For `defineProps<DropletProps<…>>()`. */
export type DropletProps<Data = unknown, Form = unknown> = {
  data: Data | Promise<Data>;
  /** After a form action, what it returned or `fail()`ed with; absent otherwise. */
  form?: Form;
};

/** The props of `+error.vue`: the error out of `handleError`. */
export type DropletErrorProps<Err = unknown> = { error: Err };

export type VueRendererOptions = {
  /**
   * Set to `false` to add `@vitejs/plugin-vue` to your Vite config yourself.
   * Give `+error.vue` files `features.customElement` so their styles are
   * inlined and travel with the markup.
   */
  plugin?: boolean;
  /**
   * Options merged into the ones this renderer passes to
   * `@vitejs/plugin-vue`: `features.customElement` is combined with the error
   * page pattern, the rest replaces the defaults.
   */
  vitePlugin?: Options;
};

// `src/` and `dist/` both sit directly under the package root.
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PACKAGE = "@dropletsjs/renderer-vue";

/**
 * What the browser modules import, for `vite dev` to pre-bundle: Vite
 * discovers no dependency from a module in `node_modules`, where a project
 * has this package, and would serve a second copy of Vue when it is asked
 * for them before the component. The last two keep Vue's chunks as they are
 * when Vite finds a library that imports Vue, or else it reloads the page:
 * with `/children` two entries share Vue from the start, and `@vue/shared`
 * exports more than `vue` passes on, which Element Plus imports.
 */
function browserDependencies(): Plugin {
  return {
    name: "droplets:vue-dependencies",
    apply: "serve",
    config({ optimizeDeps }) {
      // Core excludes the client's externals: pre-bundled, Vue would be a second copy.
      if (optimizeDeps?.exclude?.includes("vue")) return;
      return { optimizeDeps: { include: [`${PACKAGE} > vue`, `${PACKAGE}/children`, `${PACKAGE} > vue > @vue/shared`] } };
    },
  };
}

const ERROR_COMPONENT = /[\\/]\+[Ee]rror\.vue$/;

type CustomElement = NonNullable<Options["features"]>["customElement"];

type WithErrorComponentsInput = { customElement: CustomElement };

/** The error page pattern plus whatever the user matches. */
function withErrorComponents({ customElement }: WithErrorComponentsInput): CustomElement {
  if (customElement === undefined || customElement === false) return ERROR_COMPONENT;
  if (customElement === true) return true;
  return [ERROR_COMPONENT, ...(Array.isArray(customElement) ? customElement : [customElement])];
}

/** The Vue renderer, for `droplets({ renderers: [vue()] })`. */
export function vue({ plugin, vitePlugin = {} }: VueRendererOptions = {}): DropletRenderer {
  const { customElement, ...user } = vitePlugin;
  const pluginOptions: Options = {
    ...user,
    features: {
      ...user.features,
      // Error pages carry their own CSS: on the server inside the markup, in
      // the browser injected when mounted, since a failed droplet's
      // stylesheet may not be the one they need. Custom-element mode is how
      // plugin-vue inlines a component's styles (`styles` on the component).
      customElement: withErrorComponents({ customElement: user.features?.customElement ?? customElement }),
    },
  };

  return {
    name: "vue",
    extensions: [".vue"],
    readFlags,
    packages: ["vue", "@dropletsjs/renderer-vue"],
    componentTypes: "@dropletsjs/renderer-vue",
    plugins: [browserDependencies(), ...(plugin === false ? [] : [vuePlugin(pluginOptions)])],
    server: resolve(packageRoot, "dist/server.js"),
    client: resolve(packageRoot, "dist/client.js"),
    clientDev: resolve(packageRoot, "dist/client-dev.js"),
  };
}
