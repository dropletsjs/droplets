# @dropletsjs/renderer-solid

The Solid renderer for [Droplets](https://dropletsjs.dev): `+droplet.tsx` and
`+error.tsx` (or `.jsx`), rendered on the server with `@solidjs/web` and
hydrated or mounted in the browser. Several Solid droplets on one page
hydrate independently, and the host page needs no script of Solid's.

The docs page, with a live droplet: [Solid](https://dropletsjs.dev/renderers/solid/).

```bash
pnpm add solid-js@^2.0.0 @solidjs/web@^2.0.0
pnpm add -D @dropletsjs/renderer-solid @solidjs/vite-plugin@^3.0.0
```

It works with Solid 2 and with Solid 1.9, whichever the project has. For 1.9
the packages are `solid-js@^1.9.0` and `vite-plugin-solid@^2.11.0`. `solid()`
looks for them from Vite's root, and its error names the one that is missing.

```ts
// vite.config.ts
import { defineConfig } from "vite";
import { droplets } from "@dropletsjs/droplets/vite";
import { node } from "@dropletsjs/adapter-node";
import { solid } from "@dropletsjs/renderer-solid";

export default defineConfig({
  plugins: [droplets({ adapter: node(), renderers: [solid()] })],
});
```

## Details

### Components

```tsx
// src/droplets/hello/+droplet.tsx
import { createMemo, createSignal } from "solid-js";
import type { DropletProps } from "./$types"; // data: what +droplet.server.ts's load returns

export const hydrate = true; // flags: ssr, hydrate, prerender

export default function Hello(props: DropletProps) {
  const [clicks, setClicks] = createSignal(0);
  // A value when hydrating, a promise when mounted from scratch: a memo awaits either.
  const data = createMemo(() => props.data);
  return (
    <>
      <h1>{data().greeting}</h1>
      <button onClick={() => setClicks(clicks() + 1)}>{clicks()}</button>
      {props.children}
    </>
  );
}
```

On Solid 1.9 a promise needs `createResource`:
`const value = data instanceof Promise ? createResource(() => data)[0] : () => data`.

```tsx
// src/droplets/hello/+error.tsx
import type { DropletErrorProps } from "@dropletsjs/renderer-solid";

export default (props: DropletErrorProps<{ message: string }>) => (
  <>
    <p>{props.error.message}</p>
    {props.children}
  </>
);
```

- **Flags** are literal named exports of the component file; the component
  is the default export.
- **Children:** `props.children` renders the host's content.
- **Data as a promise:** a memo (1.9: a resource) of it suspends; one that
  rejects reaches the renderer's error boundary, which shows `+error.tsx`.
- **Async work of the component's own** (Solid 2) is awaited on the server, and
  hydration starts from what it settled to. The values travel as plain data in
  the droplet's payload, an error as its message alone. An async iterable is
  refused: the droplet renders its error page.
- **An error no `<Errored>` takes** in an update stops Solid 2 for the whole
  page, every Solid droplet included. One in a droplet's first render does not:
  the droplet shows its error page.
- **Forms:** `actionUrl(name?)` from `$droplets/form` gives where a form posts
  for an action in `+droplet.server.ts`, the same URL on the server and in
  the browser: `const add = actionUrl("add")` in the component, then
  `<form method="post" action={add}>`. Such a form posts as any form does.
  `ref={enhanceDropletForm(options)}` from `@dropletsjs/renderer-solid/form`
  opts it in to progressive enhancement: the submit goes by `fetch` and the
  droplet shows the result in place. Options that change go in as a function,
  `enhanceDropletForm(() => options)`. On Solid 1.9 it is the directive
  `use:enhanceDropletForm={options}`. See [Actions](https://dropletsjs.dev/guides/actions/).
- **Hydration** is keyed by the droplet's render id, so several Solid droplets
  on a page hydrate independently. The renderer sets up Solid's hydration
  state itself; hosts need no script.
- Solid, React, Preact and Hono JSX all claim `.tsx` and `.jsx` and can share
  a project: a droplet's framework is the one its file imports (`react`,
  `preact`, `solid-js`, `@solidjs/web` or `hono/jsx`), or a `/** @jsxImportSource … */` comment. See
  [Several frameworks in one project](https://dropletsjs.dev/renderers/#several-frameworks-in-one-project).

### Options

```ts
solid({
  plugin: true,     // false: register the compile plugin yourself, with solid: { hydratable: true } (1.9: ssr: true)
  vitePlugin: {},   // options for the compile plugin; ssr and solid.hydratable are the renderer's
});
```

On Solid 2 the renderer runs the parts of `@solidjs/vite-plugin` that compile
components, their CSS modules and HMR. Its diagnostics endpoint and its
performance tracks, which are for an app with an `index.html`, come with
`plugin: false` and the plugin in the Vite config; there an edit to a load
reloads the page under `vite dev`, as the plugin does for every server file.

### How it renders

`src/solid-2/` is the runtime for Solid 2, `src/solid-1/` the one for 1.9; the
project's `solid-js` says which one a build gets. For Solid 2:

- Server (`src/solid-2/server.ts`): an awaited `renderToStream` with core's
  `renderId`, so the hydration keys of two droplets on one page never meet, and
  no script of Solid's in the HTML. `children` prints the empty marker
  `<div data-droplet-children style="display: contents">` as a raw node,
  without a hydration key.
- Records (`src/solid-2/records.ts`): what async work settled to on the server,
  by hydration key. Core carries them in the droplet's payload; they are in
  `_$HY.r`, where Solid looks, only while that droplet hydrates.
- Browser mount (`src/solid-2/client.ts`): `render` of `@solidjs/web`. With an
  error page, the component renders under `<Loading>` inside an `<Errored>`;
  what throws goes through the droplet's `handleError` as thrown, and the error
  page renders in its place.
- Browser hydrate: `hydrate` of `@solidjs/web` with the same `renderId`,
  adopting the server's children markers in document order.
- `src/client-setup.ts` defines Solid's page state `window._$HY` with event
  replay off: core holds the clicks that arrive before a droplet hydrates
  and replays them itself.
- Under `vite dev`, `src/solid-2/client-dev.ts` sets new props through a signal:
  the component keeps its state.

### Changing this package

`pnpm --filter @dropletsjs/renderer-solid build` runs tsdown, then the
tests: the conformance kit (`rendererConformance()` of
`@dropletsjs/droplets/testing`) and `test/index.test.ts` use `dist/`. The
package and its tests are on Solid 2; `src/solid-1/` has no tests of its own and
typechecks against Solid 1.9 (`tsconfig.solid-1.json`). The client tests run on
Solid's development browser builds under happy-dom, the conformance kit on its
production ones; the factory and server tests run under Node. Every module core finds by path is a tsdown entry.

## Facts

- `solid()` returns the renderer named `solid`, claiming `.tsx` and `.jsx`. `src/index.ts:130`, `src/index.ts:131`
- `solid()` packages are `solid-js`, `@solidjs/web` and `@dropletsjs/renderer-solid`: a shared-extension file is Solid's when it imports one of them or names it in `@jsxImportSource`. `src/index.ts:132`, `../../droplets/src/renderer.ts:736`
- `solid()` componentTypes is `@dropletsjs/renderer-solid`: `./$types` takes `DropletProps` and `DropletErrorProps` from this package. `src/index.ts:133`, `../../droplets/src/vite/sync-types.ts:47`
- `solid()` looks for the project's packages in the `node_modules` folders from Vite's root up, when its `config` hook runs, never when `solid()` is called. `src/solid-version.ts:19`, `src/index.ts:151`
- `solid()` picks the runtime by the major version of `solid-js`: `dist/solid-2/` for 2, `dist/solid-1/` for 1. `src/solid-version.ts:47`
- `solid()` throws `solid-not-installed` without `solid-js`, `solid-version-unsupported` for a major that is not 1 or 2, `solid-web-not-installed` for 2 without `@solidjs/web`, `solid-plugin-not-installed` without the compile plugin. `src/solid-version.ts:60`, `src/solid-version.ts:63`, `src/solid-version.ts:65`, `src/solid-version.ts:75`
- `solid()` compile plugin is `@solidjs/vite-plugin` for Solid 2 and `vite-plugin-solid` for 1.x. `src/solid-version.ts:52`
- `solid()` adds three Vite plugins, which take over the hooks of the project's compile plugin once the root is known: for 1.x the first takes them all, for 2 each takes one of `solid:boundary-modules`, `solid` and `solid:css-module-classes`. `src/index.ts:143`, `src/index.ts:157`
- `solid()` throws `solid-plugin-unsupported` when `@solidjs/vite-plugin` has no part named `solid`. `src/index.ts:156`
- `solid()` sets `ssr: true` for `vite-plugin-solid`, and `ssr: false` with `solid.hydratable: true` for `@solidjs/vite-plugin`, over the `vitePlugin` options: the components compile the same as with `ssr: true`, without its app-level build. `src/index.ts:93`
- `solid()` runs the `hotUpdate` of `@solidjs/vite-plugin` in the browser's environment alone: in the server's it reloads the page for a load. `src/index.ts:101`
- `solid({ plugin: false })` looks for no compile plugin and compiles nothing. `src/index.ts:152`
- `solid()` passes core's scope filter as the compile plugin's `include` when core sets one (another renderer shares `.tsx`). `src/index.ts:138`
- `solid()` server, client, clientDev and clientSetup are `server.js`, `client.js` and `client-dev.js` of the runtime's folder and `dist/client-setup.js`, found by path. `src/index.ts:126`, `src/index.ts:176`
- `solid()` has no `readFlags`: core's default reader takes flags from the component's literal named exports. `../../droplets/src/core/discover.ts:155`
- `DropletProps` data is `Data | Promise<Data>`: a promise when mounted, the value when hydrated. `src/index.ts:41`
- `DropletProps` children is `JSX.Element` of Solid 1.9 or `Element` of Solid 2, whichever the project has. `src/index.ts:38`
- Server render is an awaited `renderToStream` with `renderId: context.renderId` and `noScripts: true`. `src/solid-2/server.ts:119`, `src/solid-2/server.ts:106`
- Server render rejects with what was thrown, as it was thrown, a rejection of async work outside a boundary included. `src/solid-2/server.ts:121`
- Server render logs an error a boundary took (`solid-error-contained`) in production alone, unless the project has `configureServerErrors`, whose hook gets it instead. `src/solid-2/server.ts:114`, `src/solid-2/server.ts:93`
- Server children is a raw `ssr()` node printing `<div data-droplet-children style="display: contents"></div>`, with no hydration key. `src/solid-2/server.ts:20`
- Server and client throw `<droplet>: the <kind> component is not a Solid component` when the default export is not a function. `src/solid-2/server.ts:30`, `src/solid-2/client.ts:69`
- Records are `[key, kind, value]`, `kind` one of `value`, `promise`, `error` and `rejected`; an error is its message alone; a render without any returns the HTML as a string. `src/solid-2/records.ts:10`, `src/solid-2/server.ts:122`
- Records are captured through `renderToStream`'s `serializer`, an option Solid's types leave out. `src/solid-2/server.ts:55`
- Records are own properties of `_$HY.r` from right before a droplet's `hydrate` until right after, a promise marked settled (`s`, `v`), an error rebuilt as `new Error(message)`. `src/solid-2/records.ts:35`, `src/solid-2/records.ts:22`
- Client mount uses `render` of `@solidjs/web`; the instance is Solid's dispose function. `src/solid-2/client.ts:142`, `src/solid-2/live-props.ts:6`
- Client mount wraps the component in `<Errored>` and `<Loading>` only when the droplet has an error page. `src/solid-2/client.ts:141`, `src/solid-2/client.ts:94`
- Error boundary passes what was thrown to `handle` (the droplet's `handleError`) as it is. `src/solid-2/client.ts:100`
- Error boundary renders nothing while `handle` runs or when it rejects. `src/solid-2/client.ts:102`
- Client mount and hydrate call `resetErrorHalt` when the first render throws: Solid 2 stops the page's reactivity on an error no boundary takes. `src/solid-2/client.ts:127`
- Client hydrate uses `hydrate` of `@solidjs/web` with `renderId: context.renderId`. `src/solid-2/client.ts:164`
- Client hydrate resets `_$HY.done` to false before each droplet. `src/solid-2/client.ts:157`
- Client hydrate hands out the server's children markers in document order; after hydration every new marker is fresh. `src/solid-2/client.ts:149`, `src/solid-2/client.ts:172`
- Children marker is filled in `onSettled` and emptied in `onCleanup`, while still connected. `src/solid-2/client.ts:57`, `src/solid-2/client.ts:58`
- Component props are getters over one signal; a `form` getter is added when the props have `data` and no `form`. `src/solid-2/live-props.ts:23`, `src/solid-2/live-props.ts:26`
- `update` (clientDev) sets the props signal: same instance, state kept; it answers false for a handle it does not know. `src/solid-2/client-dev.ts:6`, `src/solid-2/client-dev.ts:8`
- `unmount` calls the dispose function. `src/solid-2/client.ts:176`
- Solid 1.x renders with `renderToString`, `<ErrorBoundary>` and `<Suspense>`, unwraps Solid's `new Error("Unknown error", { cause })` and has no records. `src/solid-1/server.ts:40`, `src/solid-1/client.ts:83`
- `_$HY` is defined by `client-setup.ts` on import as `{ events: null, completed: null, r: {}, fe() {} }`, only when the page has none. `src/client-setup.ts:27`, `src/client-setup.ts:33`
- `_$HY` events stay `null`: Solid's own replay of early events is off; core replays held clicks. `src/client-setup.ts:9`
- `enhanceDropletForm` of `./form` is a ref, `ref={enhanceDropletForm(options)}`, and a Solid 1.9 directive, `use:enhanceDropletForm`: called with an element first, it is the directive. `src/form.ts:54`
- `enhanceDropletForm` as a ref registers its cleanup when it is called, not in the ref, where Solid 2 allows none. `src/form.ts:65`
- `enhanceDropletForm` reads its options as each submit uses them: `action` and `onSubmit` at the submit, `onResult` once the action answered. `src/form.ts:80`
- `enhanceDropletForm` without `onResult` calls the result's `update()`. `src/form.ts:88`
- `JSX.Directives` of Solid 1.9's `solid-js` is augmented with `enhanceDropletForm: EnhanceOptions | true`. `src/form.ts:93`
- Package exports are `.`, `./server`, `./client` and `./form`; `./server` and `./client` are the 1.x runtime's. `package.json:23`
- Peers are `@dropletsjs/droplets`, `solid-js ^1.9.0 || ^2.0.0`, `vite ^8.0.0` and, optional, `@solidjs/web ^2.0.0`, `@solidjs/vite-plugin ^3.0.0` and `vite-plugin-solid ^2.11.0`. `package.json:58`, `package.json:66`
- Node engine is `>=24`. `package.json:46`
- Build script runs tsdown, then the tests. `package.json:50`
- graphCheck: client entries `client-setup`, `form`, and `client` and `client-dev` of each runtime; server entries `index`, `solid-version` and `server` of each runtime. `tsdown.config.ts:19`, `tsdown.config.ts:20`
- Client unit tests alias `solid-js` and `@solidjs/web` to their development browser builds. `vitest.config.ts:14`, `vitest.config.ts:59`
- The `production` vitest project runs `test/solid-2/server-production.test.tsx` on Solid's production server builds; elsewhere under Node vitest finds the development ones. `vitest.config.ts:17`, `vitest.config.ts:37`
- Conformance runs `rendererConformance()` on the built bundles under happy-dom. `test/conformance.test.ts:9`, `vitest.config.ts:67`
