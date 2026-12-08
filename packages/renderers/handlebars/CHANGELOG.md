# @dropletsjs/renderer-handlebars

## 1.0.5

### Patch Changes

- Updated dependencies [461e72e]
- Updated dependencies [59d6f87]
  - @dropletsjs/droplets@1.0.5

## 1.0.4

### Patch Changes

- f1ace2d: Promise fields reach the component as promises, at any depth. The generated types said a load field holding a promise was `Promise<T>`, while the component got the value: the load now settles every promise in its result's plain objects and arrays (not only the top-level fields), in parallel, and hands the component each one as a promise again, already fulfilled and marked as React's `use()` reads it (`status: "fulfilled"`, `value`). This holds on the server, at hydrate, after a `_data` refresh and on a client-only mount; `+droplet.ts`'s `load` on the server gets the server data's promises the same way. A behaviour change: code that read such a field as a value reads it with `await`, `use()` or `{#await}` now. A rejection anywhere still fails the whole load (`+error.*`), and `render.timeout` still answers 504 for a promise open at the deadline.
  
  `Promise` is a built-in transport: a settled promise travels in the fragment's payload and in `_data` as a marker in its place, `{ "$$DROPLET_JS_PROMISE$$": "<element-name>:<build-hash>:<droplet-id>:<render-id>:<n>" }` (the id the server's load settling gives it), listed under `transported` as `[path, "Promise"]`, its value under a new `settled` object keyed by id, whose own transported values are listed at `["settled", "<id>", …]`, and the render named under a new `render` field (`_data` answers and fragments without markup get a render id of their own); prerendered renders store it the same way. A `transport` entry named `Promise` or `undefined` in `src/hooks.ts` is ignored, as other built-in names are. A promise inside a `Map`, a `Set` or a class instance is not settled and is refused as before. `/index.js` keeps the promises it decodes in `globalThis.__DROPLETS_JS__`, a name now reserved for Droplets (a host may push to it later; an array found there is kept as its queue), one record per render (`<element-name>:<build-hash>:<droplet-id>:<render-id>`); it needs `Promise.withResolvers` (Baseline 2024). A render id (`data-droplet-render`, a renderer's `renderId`) is now 16 base64url characters, 12 random bytes.
  
  Handlebars templates cannot wait: the renderer hands a template each promise's value, on the server and in the browser, and its `./$types` type `data` that way (`componentTypes` is `@dropletsjs/renderer-handlebars`, with `DropletProps` and `AwaitedData`). `vite dev`, and `vite build` while it prerenders, warn once per Handlebars droplet whose data holds a promise (`handlebars-data-promise`); production says nothing.
  
  `rendererConformance()` checks promise fields: `hello`'s server load returns `later` and `deep.list[0]` as promises and the component renders them through `promised()` of `src/lib/promised.ts`, and shows `later` through its framework's own construct (`{#await}`, `use()`, `<Suspense>`, async setup, `until`) under `data-testid="awaited"`, checked on the server, at hydrate with nothing logged, after a refresh and when mounted (the layout is in `conformance.ts`).
- Updated dependencies [f1ace2d]
- Updated dependencies [295ad87]
  - @dropletsjs/droplets@1.0.4

## 1.0.3

### Patch Changes

- Updated dependencies [0827d50]
- Updated dependencies [91b0bab]
- Updated dependencies [e0d0da3]
- Updated dependencies [7d0ecf5]
  - @dropletsjs/droplets@1.0.3

## 1.0.2

### Patch Changes

- 1a37eb0: Every message Droplets writes, an error it throws or a warning it logs, in `vite build`, `vite dev`, the browser and the production server, now carries a stable code and a link to its page at `https://dropletsjs.dev/errors/<code>/`, which says what happened, when it happens and the fix. A thrown error has the code as `error.code`.
  
  New `errorFormat` in `droplets.config.ts`: `"agent"` (the default) writes a block of labelled lines a coding agent can read,
  
  ```txt
  droplets error load-result-not-object
    droplet: product-card
    file: +droplet.ts
    what: load must return a plain object
    fix: return an object literal from load, e.g. return { … }, or nothing
    docs: https://dropletsjs.dev/errors/load-result-not-object.md
  ```
  
  a warning starting with `droplets warning`; `"human"` writes one line ending with the link. Any other value fails the build with `error-format-invalid`. The format applies everywhere, the production server and the browser included; there is no environment variable for it.
  
  The text and shape of every message changed: a check that matches on a message's text should match on its code instead. A production server still logs errors only, with `console.error`: the coded message, then the error. What an endpoint answers (status and message) is unchanged.
- Updated dependencies [1a37eb0]
- Updated dependencies [86cf275]
- Updated dependencies [68281df]
- Updated dependencies [5ab1b57]
- Updated dependencies [fe0b550]
- Updated dependencies [0933d3f]
  - @dropletsjs/droplets@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies
  - @dropletsjs/droplets@1.0.1

## 1.0.0

### Major Changes

- Initial release.
