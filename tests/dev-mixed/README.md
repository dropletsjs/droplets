# tests/dev-mixed

Every renderer in one project, under `vite dev` and in a production build, as
a user runs it. `test/dev.test.ts` checks that each droplet renders,
hydrates on a host page of another origin and takes edits through its
framework's HMR without a reload; `test/dev-isolation.test.ts` that a droplet
whose component fails to import fails alone and answers again once fixed;
`test/dev-installed.test.ts` that each renderer works from a real directory
in `node_modules`, as a user has it;
`test/production.test.ts` checks that none of that dev code reaches a
`vite build` for Node or Cloudflare Workers, and that a build with
`location` and `host` fixed holds no host or location token;
`test/dev-gate.test.ts` reads the packages' sources and checks that dev code
is reached through its one gate.

```bash
pnpm build                                        # the packages' dist/ first
pnpm --filter @dropletsjs/tests-dev-mixed test    # this suite
pnpm test:integration                             # every tests/* suite
```

## Details

### What it needs

- Every package built: the fixture imports `@dropletsjs/*` from their
  `dist/` (`pnpm build`, or `pnpm build:dist` to skip the unit tests).
- Chromium for Playwright (`pnpm --filter @dropletsjs/tests-dev-mixed exec
  playwright install chromium`): `test/dev.test.ts` and
  `test/dev-installed.test.ts` launch it.
- No fixed port: each suite asks the OS for free ones, so parallel runs and
  worktrees do not meet on one server.

### The fixture

`test/fixture` is one project with React, Preact, Vue, Solid, Svelte, Lit,
Hono JSX, Handlebars, a script droplet and a `contract` droplet (React, its
`ssr`/`hydrate`/`prerender` flags edited by the test). React, Preact, Solid
and Hono JSX share `.tsx`; each droplet picks its runtime with
`@jsxImportSource`. Each test copies the fixture to `.tmp/` (gitignored)
and edits the copy, never the fixture.

### `test/dev.test.ts`: `vite dev`

Starts `vite --strictPort` in `.tmp/project` and a host page on another
origin that inlines every fragment and loads `/index.js`. A `window` marker
set after load proves no edit reloaded the page. Under the default
`dev.strategy: "hmr"`:

- Every droplet answers 200; only React's modules carry `$RefreshReg$` and
  `$RefreshSig$`, only Preact's carry `__PREFRESH__` (the regression: React's
  refresh in Vite's shared `oxc` options signed a Vue composable and every
  droplet answered 500).
- A component edit keeps the count in React, Preact and Vue (a Vue
  composable's edit included, and a template edit saved in two writes, the
  file emptied first). Svelte and Solid swap in place with their own
  HMR; their count starts over. Lit and Hono JSX remount in place. Handlebars
  fetches its fragment again. A script droplet runs its cleanup, then its
  function again on the same element.
- A load edit brings new data and keeps the count: the server load for
  React, Preact, Vue, Solid, Lit and Hono JSX, the universal load for
  Svelte. No fragment is asked for again.
- Render contract: `hydrate` false to true hydrates live; every other change
  leaves the droplet as it is and shows a notice (`status`, or `alertdialog`
  with Reload page) in core's toast, or in the dev tool when it is on the
  page.
- `index.js?strategy=remount` remounts from a fresh fragment.

### `test/dev-isolation.test.ts`: a broken droplet under `vite dev`

Copies the fixture's config and renderers to `.tmp/isolation` with two
React droplets: `healthy`, the fixture's `react-hello`, and `broken`, whose
component imports `$droplets/server`. On a free port, with no browser:
`broken` and its component's module answer 500 and the terminal names the
import chain, while `healthy`, its `client.js`, its `_data` and `/index.js`
answer 200 (the regression: the server registry imported every component
statically, so one broken file failed the SSR module and every droplet with
it). With the import removed, `broken` answers 200 on the next request.

### `test/dev-installed.test.ts`: the packages installed

The workspace links the packages, so their real path is outside
`node_modules`, and Vite discovers what they import; in a user's project it
does not. For each renderer this writes a project of its own in
`.tmp/installed/<renderer>` with one droplet of the fixture, and unpacks
`@dropletsjs/droplets`, the Node adapter and the renderer, packed with
`pnpm pack`, into its `node_modules`. `vite dev` starts on a cold cache, and a
host page on another origin must show the server's markup, hydrate it and
count a click with no console error and no reload (the regression: React and
Handlebars droplets went blank, Preact ones with hooks showed their error page
and Hono JSX ones ignored clicks).

The browser asks for the component and for the renderer's client at once. A
dependency the component registers first is there for the renderer too, so one
the renderer does not list shows only when its client comes first (the
regression: now and then, on a first visit, Vue droplets ignored clicks and
Lit ones showed their error page). Each project is visited in both orders; a
plugin in its Vite config holds the component back for the second.

`vue-library` adds a small Vue package to the project, one that imports
`@vue/shared` too, and `lit-directives` imports directives and a decorator:
what Vite finds after it has bundled the renderer's list must not change those
files, or it reloads the page.

Two more React projects (`react-late`, `react-edited`) import `late-tally`, a
small React package written into their `node_modules`: one from the first
request on, one in an edit while the server runs. Vite finds it after it
started, optimizes again and reloads the page, and the droplet must then show
its content and count a click (the regression: the browser kept a `client.js`
that named the dependencies of before, two copies of React met and the
droplet went blank). Errors before that reload are expected.

### `test/production.test.ts`: `vite build`

Builds the fixture twice with a recorder plugin that writes, per Vite
environment, the code each chunk renders of each module:

- Node (`.tmp/production-node`): no `DEV_MARKERS` entry in any emitted
  JavaScript, no `update` export in a droplet's `client.js`, no code of a dev
  module (`dev-element`, `dev-notify`, `dev-contract`, `dev-tool`,
  `client-dev`, the devtools) in any chunk, and no file with `dev` in its
  name in `dist/`.
- Cloudflare Workers (`.tmp/production-cloudflare`, `DROPLETS_ADAPTER=cloudflare`):
  `worker.js` is the only server file; no `process.env.NODE_ENV` left, no
  `*.development.js` module, no `jsxDEV` (Hono's modules excepted),
  `react-stack-bottom-frame` or `[Vue warn]`, no dev marker; every
  framework's droplet answers 200 from it.

### `test/dev-gate.test.ts`: the sources

Parses every `.ts`/`.tsx` under `packages/droplets/src` and each
`packages/renderers/*/src` with the TypeScript compiler API, no build. A dev
module is `runtime/dev-*.ts` or a renderer's `client-dev.ts`. A value
import of one (type-only imports are erased) must come from another dev
module, from `packages/droplets/src/vite/` (the build and the dev server,
Node code that is never a bundle: they log through `dev-log.ts`), or every
use of what it imports sits inside `if (import.meta.env.DEV) { … }`, as
`entry-client.ts` uses `installDevElement`; a dynamic `import()` of a dev
module sits inside that block too. Each `installDev…` call is inside the
gate and happens once per class, and a dev module has no top-level
expression statement.

### Changing it

Dev code added to a package needs a marker in `DEV_MARKERS`: a string or
pattern only that dev code holds. A new dev module's file name goes in
`DEV_MODULE`. A new renderer goes into the fixture, `vite.config.ts` and the
droplet lists of both tests.

## Facts

- `DEV_MARKERS` lists the text only HMR or `vite dev` code holds. `test/production.test.ts:29`
- `DEV_MARKERS` is checked in every emitted `.js`/`.mjs` file of the Node build. `test/production.test.ts:248`
- `DEV_MARKERS` is checked in the Cloudflare `worker.js`. `test/production.test.ts:310`
- `DEV_MODULE` matches the dev modules by file name: `dev-element`, `dev-notify`, `dev-contract`, `dev-tool`, `client-dev`, `devtools/`. `test/production.test.ts:99`
- Dev module code rendered into any chunk of any environment fails the production test. `test/production.test.ts:270`
- Production `dist/` holds no file with `dev` in its name (case-insensitive). `test/production.test.ts:270`
- Droplet `client.js` in production exports no `update` hook. `test/production.test.ts:260`
- Production build runs `vite build` with `NODE_ENV` removed, since vitest's `NODE_ENV=test` builds for development. `test/production.test.ts:183`
- Dev gate test reads the sources of `packages/droplets/src` and `packages/renderers/*/src`, `node_modules` and `dist` left out. `test/dev-gate.test.ts:22`, `test/dev-gate.test.ts:29`
- Dev gate test counts `runtime/dev-*.ts` and `client-dev.ts` as dev modules and `packages/droplets/src/vite/` as build tooling, free to import them. `test/dev-gate.test.ts:33`, `test/dev-gate.test.ts:35`
- Dev gate test takes `if (import.meta.env.DEV)` as the gate; a value import of a dev module must have every use inside one, and a dynamic `import()` of one must sit inside one. `test/dev-gate.test.ts:40`, `test/dev-gate.test.ts:87`, `test/dev-gate.test.ts:115`
- Dev gate test fails on an `installDev…` call outside the gate or twice for one class, and expects `entry-client.ts`'s `installDevElement(DjsDropletElement)`. `test/dev-gate.test.ts:134`, `test/dev-gate.test.ts:153`
- Dev gate test fails on an expression statement at a dev module's top level. `test/dev-gate.test.ts:156`
- Production build recorder plugin writes `rendered-<environment>.json` per Vite environment. `test/production.test.ts:127`
- Node production build has the environments `client`, `server` and `ssr`. `test/production.test.ts:227`
- Cloudflare production build has the environments `client` and `server`; `worker.js` is the only file outside `client/`. `test/production.test.ts:289`
- Cloudflare `worker.js` contains no `process.env.NODE_ENV`. `test/production.test.ts:298`
- Cloudflare `worker.js` bundles no `*.development.js` module and none of `jsxDEV`, `react-stack-bottom-frame`, `[Vue warn]`. `test/production.test.ts:102`, `test/production.test.ts:301`
- Hono modules are exempt from the `jsxDEV` check: Hono's JSX runtime is named `jsxDEV` in production too. `test/production.test.ts:108`
- Cloudflare `worker.js` renders the React, Preact, Vue, Solid, Svelte, Lit and Hono JSX droplets with 200; Handlebars is not in that list. `test/production.test.ts:321`
- Production builds are copied to `.tmp/production-node` and `.tmp/production-cloudflare`, and with `location` and `host` fixed to `.tmp/production-node-fixed` and `.tmp/production-cloudflare-fixed`. `test/production.test.ts:159`
- `TOKEN_MARKERS` (`DROPLET_LOCATION`, `DROPLET_HOST`, `DROPLET_PATH`, `droplets.invalid`, `host-tokens`) are absent from `dist/server*`, `dist/worker.js`, the stored renders, the prerender files and the server modules of a build with `location` and `host` fixed, and present in the builds that compute them per request. `test/production.test.ts:143`, `test/production.test.ts:339`
- The fixed builds add a prerendered React droplet `where` that writes `droplet.url()` and `host`, with one entry whose `file` is `home`. `test/production.test.ts:146`, `test/production.test.ts:159`
- Both fixed builds write `client/assets/prerendered/where/home.html`, byte for byte the built Node server's or Worker's answer to `POST /droplets/where` with `{ props: {} }`; the live builds write none. `test/production.test.ts:377`
- `vite dev` answers `/assets/prerendered/<id>/<file>` and its `.html` `404`, past Vite's own middleware, warning once per path. `test/dev.test.ts:203`
- Fixture adapter is Cloudflare when `DROPLETS_ADAPTER=cloudflare`, Node otherwise. `test/fixture/vite.config.ts:19`
- Fixture registers every renderer and `dropletsDevtools()`. `test/fixture/vite.config.ts:23`
- Fixture element is `djs-mixed`, `cors: true`; `trustedOrigins` holds `DEV_MIXED_HOST` (the host page's origin) and `dev.server.port` is `DEV_MIXED_PORT`, each only when set. `test/fixture/droplets.config.ts:3`
- Dev test host page listens on `localhost` port 0 and loads `/index.js` with the page's query; the dev server's port comes from `onFreePort()` of `@dropletsjs/shared/vitest`. `test/dev.test.ts:154`, `test/dev.test.ts:156`
- Dev test runs `vite --strictPort` in `.tmp/project`, a copy of the fixture, with `PORT=5555`, `DEV_MIXED_PORT` and `DEV_MIXED_HOST` in the environment: `vite dev` stays on `dev.server.port`. `test/dev.test.ts:163`
- Dev and isolation tests start once Vite's own output names their port (`listensOn`) and the server answers: a server another run left on the port never passes for theirs. `test/dev.test.ts:75`, `test/dev-isolation.test.ts:42`
- Dev test droplets: `react-hello`, `preact-hello`, `vue-hello`, `solid-hello`, `svelte-hello`, `lit-hello`, `hono-hello`, `hbs-hello`, `hbs-live`, `script-hello`, `contract`. `test/dev.test.ts:41`
- Dev test waits for `hbs-live` (a hydrated Handlebars template, whose markup cannot say so) through the element's `_hydrated`. `test/dev.test.ts:123`
- Dev test fragment requests send `x-droplet-location` set to the host page. `test/dev.test.ts:62`
- Dev test no-reload check: a `window.loaded` marker set after load must survive every edit. `test/dev.test.ts:119`, `test/dev.test.ts:134`
- Dev test uses Chromium through `@playwright/test`. `test/dev.test.ts:173`
- Isolation test runs `vite --strictPort` on a port from `onFreePort()` in `.tmp/isolation`: the fixture without its droplets, plus `healthy` (a copy of `react-hello`) and `broken` (a React component importing `$droplets/server`). `test/dev-isolation.test.ts:17`, `test/dev-isolation.test.ts:58`
- Isolation test: `broken` and `/src/droplets/broken/+droplet.tsx?droplets-renderer=react` answer 500 and the output names `$droplets/server … src/droplets/broken/+droplet.tsx`; `broken/client.js` (the registry's entry, which imports the refused component) and `healthy`, its `client.js`, `_data` and `/index.js` answer 200. `test/dev-isolation.test.ts:82`
- Isolation test: with the import removed, `broken` answers 200 within 15 s, with no restart. `test/dev-isolation.test.ts:97`
- Installed test: one project per renderer in `.tmp/installed/<name>`, with one droplet of the fixture, rewritten in `vue-library` and `lit-directives`; a shared project would let another droplet's import register a dependency the renderer does not list. `test/dev-installed.test.ts:59`
- Installed test unpacks `pnpm pack` of core, the Node adapter and the renderer into the project's `node_modules`, and links their `dependencies` from the workspace; frameworks and Vite resolve from this package. `test/dev-installed.test.ts:121`
- Installed test fails on a page error, a console error, a droplet that does not hydrate, a click that does not count (Handlebars has none) a framework module served outside `.vite/deps` and a reload by Vite. `test/dev-installed.test.ts:382`
- Installed test visits each project twice, each time on a cold cache: as the requests come, and with `COMPONENT_LAST` set, when the component's client transform waits until the renderer's `dist/` modules are served and none came for 300 ms. `test/dev-installed.test.ts:93`, `test/dev-installed.test.ts:344`
- Installed test: `late-tally` imports `react` and `react/jsx-runtime`; with `react` alone Vite adds it without a reload. The test waits for Vite's "optimized dependencies changed. reloading". `test/dev-installed.test.ts:399`, `test/dev-installed.test.ts:468`
- Dev test warms up once so Vite's dependency optimization reload happens before the tests. `test/dev.test.ts:174`
- `$RefreshSig$`/`$RefreshReg$` only in React modules, `__PREFRESH__` only in Preact modules under `vite dev`. `test/dev.test.ts:219`
- React, Preact and Vue keep the count through a component edit. `test/dev.test.ts:233`
- A Vue template edit saved in two writes (the file emptied, 400 ms, then written) keeps the count. `test/dev.test.ts:326`
- Svelte and Solid swap in place; their count starts over and no fragment is fetched again. `test/dev.test.ts:291`
- Lit and Hono JSX remount and log `<id>: no HMR of its framework took this edit; remounted in place`. `test/dev.test.ts:357`, `test/dev.test.ts:385`
- Handlebars edit fetches the fragment again for a template that does not hydrate (`POST /droplets/hbs-hello`); a hydrated one (`hbs-live`) remounts in place and logs `hbs-live: no HMR of its framework took this edit; remounted in place`. `test/dev.test.ts:394`, `test/dev.test.ts:404`
- Script droplet edit runs the cleanup, then the function again on the same element. `test/dev.test.ts:417`
- Load edit updates data and keeps the count without a fragment request. `test/dev.test.ts:437`
- Render contract `hydrate` false to true hydrates live, with a `status` toast and no Reload button. `test/dev.test.ts:406`
- Render contract `hydrate` on to false and `ssr` false to true show an `alertdialog` toast with Reload page. `test/dev.test.ts:423`, `test/dev.test.ts:438`
- Render contract toasts: never more than three at once; a newer notice for the same flag replaces the older. `test/dev.test.ts:521`, `test/dev.test.ts:510`
- Render contract notice goes to the dev tool, not a toast, with `?injectTool=true`. `test/dev.test.ts:466`
- `index.js?strategy=remount` remounts React from a fresh fragment. `test/dev.test.ts:485`
- `dev.strategy` defaults to `"hmr"`. `../../packages/droplets/src/core/config.ts:546`
- Test timeout 60 s, hook timeout 120 s. `vitest.config.ts:7`
- Test script is `vitest run`. `package.json:9`
- `.tmp/` is gitignored. `../../.gitignore:50`
