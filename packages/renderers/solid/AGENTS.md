`@dropletsjs/renderer-solid`: the Solid renderer, `+droplet.tsx` rendered with `@solidjs/web` (`solid-js/web` on Solid 1.9) on the server and hydrated or mounted in the browser.

Shared renderer rules: `../AGENTS.md`.

## Rules

- Code bound to Solid 2 lives in `src/solid-2/`, code bound to Solid 1.x in `src/solid-1/`, which is supported as it is and has no tests; what is the same for both (`client-setup.ts`, `form.ts`, `index.ts`) stays in `src/`.
- The renderer passes `rendererConformance()` of `@dropletsjs/droplets/testing` on its built bundles.
  Checked by: `test/conformance.test.ts`.
- The Solid version and its compile plugin are the project's, looked up from Vite's root (`src/solid-version.ts`), never what is installed next to the renderer; a missing or unsupported one is a `droplets:` error that names what to install.
  Checked by: `test/solid-version.test.ts`, `test/index.test.ts` ("refuses the Solid of Vite's root, whatever the working directory has").
- `@solidjs/web` and both compile plugins are optional peers: of `dist/`, only `solid-2/` imports one, `@solidjs/web`, and the types hold without them.
  Checked by: `tests/packages/test/packed.test.ts` ("needs an optional peer in the Solid 2 runtime alone, and in no types").
- Components always compile to SSR output where the consumer is the server and to hydratable DOM output in the browser, whatever `vitePlugin` says.
  Checked by: `test/index.test.ts`.
- Hydration keys start with core's `renderId`, on the server and in the browser, so droplets on one page never share keys.
  Checked by: `test/solid-2/server.test.tsx`, `test/solid-2/hydration.test.tsx`.
- Every `hydrate` resets `_$HY.done`, so a droplet hydrates in place after another one did.
  Checked by: `test/solid-2/hydration.test.tsx`.
- No script of Solid's is in the HTML: the hydration records are plain data in core's payload, never evaluated, their keys own properties of `_$HY.r` while their droplet hydrates and gone after; an error among them is its message alone.
  Checked by: `test/solid-2/server.test.tsx`, `test/solid-2/hydration.test.tsx` ("takes records as data").
- What a component throws reaches `handleError` as it was thrown, on the server and in the browser.
  Checked by: `test/solid-2/server.test.tsx`, `test/solid-2/client.test.tsx`.
- What Solid 2 does not document is used in `src/solid-2/` alone, each with a test of the behaviour it gives: `renderToStream`'s `serializer`, `_$HY.done` and `_$HY.r`, a promise's `s` and `v`, `resetErrorHalt`, the `solid-js/server/errors` symbol.
  Checked by: `test/solid-2/`, `test/conformance.test.ts`.
- `client-setup.ts` keeps Solid's own event replay off (`events: null`); core replays the clicks held before hydration.
- The children marker is emptied while it is still in the document, before Solid removes it.
  Checked by: `test/solid-2/client.test.tsx`.
- `client-dev.ts` of the project's runtime is the renderer's `clientDev`, imported only under `vite dev`; a production build holds none of it.
  Checked by: `tests/dev-mixed/test/production.test.ts`.
- The client entries (`client-setup`, `form`, `client` and `client-dev` of each runtime) never reach `index`, `solid-version`, a runtime's `server` or a Node built-in.
  Checked by: `graphCheck()` in `tsdown.config.ts`, `tests/packages/test/packed.test.ts`.
- Every module core finds by path (`dist/client-setup.js`, and `server.js`, `client.js`, `client-dev.js` in `dist/solid-1/` and `dist/solid-2/`) is a tsdown entry.
  Checked by: `test/index.test.ts`, `tests/packages/test/packed.test.ts`.
- The package imports only what its `package.json` declares.
  Checked by: `tests/packages/test/packed.test.ts`.
- `build` runs tsdown, then the tests, which use `dist/`; `build:dist` only compiles.
  Checked by: `package.json`.

If you need the facts, read them from `README.md` (`## Facts`, one per line: grep for the subject).

Code style: `../../../docs/style/code.md`.
