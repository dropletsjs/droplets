# @dropletsjs/renderer-vue

The Vue 3 renderer for [Droplets](https://dropletsjs.dev): `+droplet.vue` and
`+error.vue` single-file components, rendered with `vue/server-renderer` and
hydrated or mounted in the browser. It compiles them with `@vitejs/plugin-vue`.

The docs page, with a live droplet: [Vue](https://dropletsjs.dev/renderers/vue/).

```bash
pnpm add @dropletsjs/renderer-vue vue
```

```ts
// vite.config.ts
import { defineConfig } from "vite";
import { droplets } from "@dropletsjs/droplets/vite";
import { node } from "@dropletsjs/adapter-node";
import { vue } from "@dropletsjs/renderer-vue";

export default defineConfig({
  plugins: [droplets({ adapter: node(), renderers: [vue()] })],
});
```

```vue
<!-- src/droplets/hello/+droplet.vue -->
<script lang="ts">
export const hydrate = true; // flags: ssr, hydrate, prerender
</script>

<script setup lang="ts">
import { ref } from "vue";
import type { DropletProps } from "./$types"; // data: what +droplet.server.ts's load returns
import { DropletChildren } from "@dropletsjs/renderer-vue/children";

const props = defineProps<DropletProps>();
// A value when hydrating, a promise when mounted from scratch.
const { greeting } = await props.data;
const clicks = ref(0);
</script>

<template>
  <h1>{{ greeting }}</h1>
  <button @click="clicks += 1">{{ clicks }}</button>
  <DropletChildren />
</template>
```

```vue
<!-- src/droplets/hello/+error.vue -->
<script setup lang="ts">
import { DropletChildren } from "@dropletsjs/renderer-vue/children";
defineProps<{ error: { message: string } }>();
</script>

<template>
  <p>{{ error.message }}</p>
  <DropletChildren />
</template>
```

## Details

### Options

```ts
vue({
  plugin: true,   // false: register @vitejs/plugin-vue yourself
  vitePlugin: {}, // options for @vitejs/plugin-vue
});
```

`features.customElement` (or the older top-level `customElement`) is combined
with the error page pattern; every other key is passed as you give it. With
`plugin: false`, give `+error.vue` files `features.customElement`, so their
styles are inlined.

### Components

- **Flags** are literal exports in a plain `<script>` next to
  `<script setup>` (both blocks share their `lang`). Comments, `<script setup>`
  and the template never count.
- **Children:** `<DropletChildren />` from `@dropletsjs/renderer-vue/children`
  renders the host's content (`<slot>` in a Vue template is Vue's own slot).
  It may sit under a `v-if`; the content is moved out and back, never
  destroyed.
- **Data as a promise:** the component runs inside `<Suspense>`, so
  `await props.data` works; with an error page, a rejection (or any render
  error) reaches the renderer's error boundary, which shows `+error.vue` with
  what `handleError` made of it.
- **Styles:** SFC `<style>` blocks, scoped included, reach the droplet's
  stylesheet. `+error.vue` compiles in custom-element mode, so its styles are
  inlined and travel with the markup: in the fragment's `head` on the server,
  moved to `<style data-droplet-vue>` in the document head in the browser.
- **Forms:** `actionUrl(name?)` from `$droplets/form` gives where a form posts
  for an action in `+droplet.server.ts`, the same URL on the server and in
  the browser: `const add = actionUrl("add")` in `<script setup>`, then
  `<form method="post" :action="add">`. Such a form posts as any form does.
  The composable `useEnhanceDropletForm(formRef, options?)` from
  `@dropletsjs/renderer-vue/form` opts it in to progressive enhancement: the
  submit goes by `fetch` and the droplet shows the result in place. See
  [Actions](https://dropletsjs.dev/guides/actions/).

Under `vite dev`, a load edit patches a live droplet's props and keeps its
state, unless its `setup` awaited `data`: that one remounts.

### Changing this package

`pnpm --filter @dropletsjs/renderer-vue build` runs tsdown, then the tests,
which import `dist/`. `./children` and `./form` are client entries: they
import only `vue` and `@dropletsjs/droplets/enhance`.

## Facts

- `vue()` name is `"vue"`. `src/index.ts:109`
- `vue()` extensions are `[".vue"]`: it claims `+droplet.vue` and `+error.vue`. `src/index.ts:110`
- `vue()` packages are `vue` and `@dropletsjs/renderer-vue`: another renderer's droplet that imports either fails the build. `src/index.ts:112`, `../../droplets/src/vite/renderer-graphs.ts:77`
- `vue()` sets no `suffixes` and no `clientSetup`. `src/index.ts:108`
- `vue()` componentTypes is `@dropletsjs/renderer-vue`: `./$types` takes `DropletProps` and `DropletErrorProps` from it. `src/index.ts:113`, `../../droplets/src/vite/sync-types.ts:47`
- `vue()` server, client and clientDev are `dist/server.js`, `dist/client.js`, `dist/client-dev.js` under the package root. `src/index.ts:115`
- `vue()` plugins are `droplets:vue-dependencies`, then `@vitejs/plugin-vue`; `plugin: false` leaves only the first. `src/index.ts:114`
- `droplets:vue-dependencies` adds `vue`, this package's `children` and `@vue/shared` to `optimizeDeps.include` under `serve`: Vite discovers no dependency from a module in `node_modules`, where a project has this package. With `vue` alone, a library that imports it (or `@vue/shared`, as Element Plus does), found on the first visit, would reload the page. `src/index.ts:75`
- `droplets:vue-dependencies` adds nothing when `vue` is in `optimizeDeps.exclude`, where core puts the client's externals: pre-bundled, it would be a second copy. `src/index.ts:74`
- `vitePlugin` keys other than `customElement` and `features.customElement` reach `@vitejs/plugin-vue` as given. `src/index.ts:95`
- `vitePlugin.features.customElement` wins over the top-level `vitePlugin.customElement`, which is never passed on. `src/index.ts:95`, `src/index.ts:104`
- Error page pattern `/[\\/]\+[Ee]rror\.vue$/` is added to the user's `customElement` patterns; `customElement: true` keeps every component in custom-element mode. `src/index.ts:80`, `src/index.ts:89`
- `readFlags` lives in `src/flags.ts` and reaches core on the renderer object; the package entry does not export it. `src/flags.ts:9`, `src/index.ts:111`
- `readFlags` reads only the plain `<script>` block, from `vue/compiler-sfc`'s `parse`. `src/flags.ts:10`
- `readFlags` parses the block as TSX for `lang="tsx"` or `lang="jsx"`, as TypeScript otherwise. `src/flags.ts:14`
- `readFlags` returns `undefined` for a component without a plain `<script>`. `src/flags.ts:11`
- `readFlags` ignores flags in comments, `<script setup>` and the template. `test/index.test.ts:95`
- `DropletProps` has `data` (a promise when mounted, the value when hydrated) and `form?`; no `children`. `src/index.ts:30`
- Server `render` uses `createSSRApp(component, props)` and `renderToString` of `vue/server-renderer`. `src/server.ts:27`, `src/server.ts:29`
- Server `render` provides `null` as the children host: `DropletChildren` renders the bare marker. `src/server.ts:28`
- Server `render` of an error page returns `{ html, head }` with one `<style>` per entry of the component's `styles`; plain HTML when it has none. `src/server.ts:34`
- Server `render` throws `component-not-renderable` (`the <kind> component is not a Vue component`, for the droplet) when the default export is neither an object nor a function. `src/server.ts:18`
- Children marker is `<div data-droplet-children style="display: contents">`, inside a fragment root, so it never inherits a scoped-style attribute. `src/children.ts:38`, `src/children.ts:49`
- Children host reaches `DropletChildren` through app-level `provide`, under `Symbol.for("droplets:vue:children")`. `src/children.ts:30`, `src/client.ts:146`
- `DropletChildren` calls `host.fill(marker)` in `onMounted` and `host.empty(marker)` in `onBeforeUnmount`, before Vue removes the DOM. `src/children.ts:42`, `src/children.ts:46`
- Client `mount` uses `createApp`; `hydrate` uses `createSSRApp`; the instance is the app. `src/client.ts:145`, `src/client.ts:162`
- Client root renders the component under `<Suspense>`, so `await props.data` in `<script setup>` works. `src/live-props.ts:18`
- Client `mount` with an error page wraps the root in `DropletBoundary` (`onErrorCaptured`): the first error goes through `handle`, the error page renders with its result, nothing while it runs or when it rejects. `src/client.ts:109`, `src/client.ts:139`
- Client `mount` and `hydrate` of an error page inject its `styles` into `document.head` as `<style data-droplet-vue="<users>">`, once per text, the attribute counting the mounted instances that use it; `unmount` takes one off and removes the element at zero. `src/client.ts:60`, `src/client.ts:98`, `src/client.ts:170`
- Client `hydrate` moves the target's top-level `<style>` elements (an error page's `head`) into `document.head` first, so hydration finds no mismatch. `src/client.ts:90`, `src/client.ts:159`
- Client `unmount` calls `app.unmount()`. `src/client.ts:172`
- Client dev `update` sets the root's props and waits for `nextTick`; the component keeps its state. `src/client-dev.ts:16`
- Client dev `update` returns `false` when the component's `setup` is async (Vue's `asyncDep`), and core remounts. `src/client-dev.ts:15`
- Client dev `update` returns `false` for an app it did not mount. `src/client-dev.ts:12`
- `./form` exports `useEnhanceDropletForm(formRef, options?)`: it follows the ref with `watch` (`immediate`, `flush: "post"`) and stops with the component. `src/form.ts:46`, `src/form.ts:68`
- `./form` reads its options at each submit; without `onResult` it calls `result.update()`. `src/form.ts:63`
- Package exports are `.`, `./server`, `./client`, `./children`, `./form`, `./package.json`. `package.json:23`
- Dependency is `@vitejs/plugin-vue` `^6.0.0`; peers are `@dropletsjs/droplets`, `vue` `^3.5.0`, `vite` `^8.0.0`. `package.json:63`, `package.json:66`
- Node engine is `>=24`. `package.json:51`
- Build script runs tsdown, then the tests. `package.json:54`
- Typecheck is `vue-tsc`. `package.json:58`
- tsdown entries are `index`, `server`, `client`, `client-dev`, `children`, `form`. `tsdown.config.ts:6`
- graphCheck client entries are `client`, `client-dev`, `children`, `form`; server modules `index`, `server`. `tsdown.config.ts:9`
- Suite runs on `rendererTests` from `@dropletsjs/shared/vitest` (happy-dom). `vitest.config.ts:1`
