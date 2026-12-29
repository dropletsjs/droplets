# Design notes

**This is a log of decisions, not a spec: what ships is what the guides describe, and an item marked pending is not a promise for any release.**

How to read this: each section is one design decision, recorded as it was taken, with its reasons and how much of it is built.
What ships is described by the guides at https://dropletsjs.dev; where the two differ, the guides are right.

## The payload contract: plain JSON plus transported values (built 2026-11-27)

- What a droplet sends the browser (the server load's data, an action's
  result as `form` or as the JSON answer) is plain JSON plus `Date`, `Map`,
  `Set`, `URL`, `BigInt` and (since 1.0.4) `Promise`, nested. A load's
  promises in plain objects and arrays are settled and stay promises,
  marked `status`/`value`; one elsewhere is refused. It is checked on every render, so a
  value that renders at SSR never fails only later through `_data`.
- Wire form: each value in its JSON form in place (ISO string, `[k, v]`
  pairs, array, `href`, decimal string), and a side table next to
  `data`/`form`, `transported: [[path, name], …]` (a promise is `{ "$$DROPLET_JS_PROMISE$$": "<id>" }`
  in place, the id `<element-name>:<build-hash>:<droplet-id>:<render-id>:<n>` that
  `settle()` gave it, its value at `settled["<id>"]`, its own values listed at
  `["settled", "<id>", …]`, the render named under `render`), inner values first,
  absent when empty: a plain payload is byte for byte what it was.
- A value outside the contract (a cycle, a function, a class with no
  transport, an unsettled promise, `undefined` in an array, `NaN`) is a render error
  naming its path (`payload-not-serializable`): `+error` for a load, `500`
  for an action.
- Only the browser decodes, over a payload its own server sent: names reach
  a decoder through a `Map`, paths only through own keys and in-range
  indices. The server decodes nothing a request carries; the two ways a
  result goes back to it (the signed no-JS token, the POSTed `form` of a
  droplet that does not hydrate) stay plain JSON, and a result holding a
  transported value is left out of them, with a dev warning.
- Author transports (built 2026-11-27): `transport` in `src/hooks.ts` (or
  `.js`), `{ Name: { encode, decode } }`, `encode` returning `false` for a
  value not its own. The file is imported by the server registry and by
  `/index.js`, so the element and enhanced forms decode with one table.
  Author encoders run before the built-ins (a subclass of `Map` with its
  own entry travels by that name); an entry named like a built-in, one
  that is not two functions, or a `transport` that is not a plain object
  is ignored on both sides, with a dev warning (`transport-ignored`). The
  file stays framework-agnostic and reaches no server code and no Node
  built-in, refused at build and in dev with the chain. Under `vite dev` the
  server encodes the next request with an edit; the page reloads by
  `dev.strategy` (`droplets:hooks`).

### Where `load` runs: once, on the server (built in 1.0.3, decided 2026-11-19)

- The server sends `+droplet.ts`'s `load` result in the fragment as
  `data-droplet-payload="data"`, and the element hands it to the component at
  hydrate without running `load` in the browser. Without `+droplet.ts`, the
  `data` payload is the server data.
- The element reads, in order: the `data` payload, then component; else the
  `server` payload (the server data, written only when the server did not run
  `load`: `ssr = false`, `?noSSR`, `rerunLoad`), then `load`, then component;
  else the context, `_data`, `load`, component. A fragment carries at most
  one of the two data payloads; a prerendered render keeps both and each
  request gets the one it needs.
- `render: { rerunLoad: true }` in `droplets.config.ts` keeps `load` running
  at hydrate, over the `server` payload; `false` is the default, any other
  value fails the build.
- `load` still runs in the browser on a refresh, on a client-only mount and
  on the `_data` fallback. Not running it at hydrate is a breaking change,
  stated in the 1.0.3 changeset.
- Everything that goes into the HTML (the server data and `load`'s result)
  follows the payload contract above. On the server `load` gets the server
  data in memory; that data is still checked on every render.

### Promises in a load's data (built in 1.0.4, decided 2026-12-02)

- The generated types say a field holding a promise is `Promise<T>`, so the
  component gets a promise. A load's promises in plain objects and arrays,
  at any depth, are awaited in parallel and reach every consumer as promises
  again, already fulfilled and marked `status: "fulfilled"`, `value`, which
  React's `use()` reads synchronously: on the server, at hydrate, after a
  `_data` refresh and on a client-only mount. A promise inside a `Map`, a
  `Set` or a class instance is not walked, and is refused.
- A rejection anywhere fails the whole load (`+error.*`); a promise still
  open at `render.timeout` answers `504`. No per-field failure, no per-field
  timeout. A promise in a `hydrate = false` droplet gets no special handling.
- `Promise` is a built-in transport (the wire form above). In the browser:
  parse, apply the transports (a promise marker becomes a registry promise),
  resolve from `settled`, render.
- The registry is `globalThis.__DROPLETS_JS__`, a name reserved for Droplets.
  `/index.js` creates it and fills it from the JSON payload; the fragment
  carries no executable script. One record per render, keyed
  `<element-name>:<build-hash>:<droplet-id>:<render-id>`, its promises by
  their full id; a payload reaches only its own element's promises. A render
  id is 12 random bytes in base64url (16 characters). An array already at
  that name is kept as its push queue. A prerendered fragment embedded twice
  shares one record.
- Handlebars has no async construct: its renderer hands the template the
  value of every promise in `data`, on the server and at mount, and its
  types say the awaited type. A Handlebars droplet whose data holds a promise
  warns once under `vite dev` and `vite build` (`handlebars-data-promise`);
  a production server says nothing.
- On the server each engine reads such a promise its own way: Svelte's
  `{#await}`, Solid's `<Suspense>`, Lit's `until` and hono/jsx's `use()` in
  `<Suspense>` render their pending branch; React's `use()`, Preact's `use()` in `<Suspense>`, Vue's async
  setup and Handlebars render the value. At hydrate every one shows the
  value, with no hydration mismatch. The renderer conformance kit checks
  this on every renderer (`data-testid="awaited"`).

## Inline payloads: plain JSON by default, `fragmentDataEncoding` (built in 1.0.5, decided 2026-12-07)

- The fragment's payload scripts (`data-droplet-payload="context"`, `"data"`,
  `"server"`) carry the JSON as text, `type="application/json"`, instead of
  base64: readable in a page's source, smaller before compression, and parsed
  without a decode step.
- `<`, `>`, `&`, U+2028 and U+2029 are written as `\u` escapes after
  `JSON.stringify`, which only changes string contents: `<` alone keeps
  `</script>` and `<!--` from ending or altering the script, the others keep
  the text inert for any tool a host runs over it, and the text stays valid
  JSON.
- `fragmentDataEncoding: "base64"` in `droplets.config.ts` writes the old
  form, `type="application/text"`, for a host or filter that rewrites inline
  script text. The browser picks by `type`, so `/index.js` reads both whatever
  the server says; any other `type` is unreadable, as a payload that does not
  parse. A prerendered fragment uses the build's value.
- `data-droplet-context` (an attribute) and `x-droplet-props` (a header) stay
  base64.

## Solid 2, with Solid 1.9 as legacy (built in 1.1.0, decided 2026-12-19 to 2026-12-28)

- **One renderer, the project's Solid.** `solid()` looks up `solid-js` from
  Vite's root and takes the runtime of its major version, `src/solid-2/` or
  `src/solid-1/`. No option names the version. A missing or unsupported
  package is an error that names what to install.
- **Solid 2 is the default**: the docs, the examples, `create-droplets` and
  `djs add` are written for it. Solid 1.9 stays supported as it is, without
  tests of its own, and is not promoted. `djs add` never raises a project's
  version: where 1.9 is installed it writes 1.9. Few projects had many Solid
  components yet, so moving now cost the least.
- **The compile plugin is the project's.** `@solidjs/vite-plugin` and
  `vite-plugin-solid` are both optional peers, as is `@solidjs/web`: one
  package cannot depend on both without installing the wrong one for
  everybody. A 1.9 project therefore installs `vite-plugin-solid` itself when
  it upgrades, a breaking change. The renderer runs the plugin's parts that
  compile components, their CSS modules and HMR, not the ones made for an app
  with an `index.html`.
- **No script of Solid's in the HTML.** The server awaits `renderToStream`
  with `noScripts: true`, so async content is in the HTML. What hydration
  needs from it, Solid's records, is taken from the render's serializer, sent
  as plain data in the droplet's payload and put where Solid looks
  (`_$HY.r`) only while that droplet hydrates. An error among them is its
  message alone, rebuilt as an `Error` by the Solid renderer and not by a
  built-in transport; in production Solid makes the message generic.
- **The renderer contract gains optional `records`** for it: `render` returns
  `{ html, records }`, `hydrate` reads `context.records`. They follow the
  payload contract above, so an async iterable is refused.
- **Late hydration.** `_$HY.done` is set to false before every `hydrate()`:
  Solid marks the whole page as hydrated after the first one.
- **Errors.** A mounted droplet with an error page renders inside `<Errored>`
  and `<Loading>`, and `handleError` gets what was thrown as it was thrown.
  Solid 2 stops the whole page's updates after an error no boundary takes.
  When a first render throws, the renderer starts them again with
  `resetErrorHalt()` (internal in Solid), or the error page would stay blank.
  An error in a later update is left to the author's `<Errored>`.
- **Forms.** `enhanceDropletForm` is one export for both: a ref on Solid 2,
  `ref={enhanceDropletForm(options)}` or `(() => options)`, and the directive
  on 1.9. Solid 2 has no `use:`. The options are read at each submit.
- **Live props** are unchanged: only `vite dev` updates them, and Solid 2
  applies them a microtask later, before paint.
- **HMR** is the refresh built into `@solidjs/vite-plugin`. A component edit
  starts its state over, as solid-refresh does on 1.9.
- **Parts of Solid it does not document** (the serializer, `_$HY`,
  `resetErrorHalt`) are used in `src/solid-2/` alone, each with a test of the
  behaviour it gives.
- `apps/demo` moves to Solid 2 after the release.

## Errors: one registry of codes, and `errorFormat` (built in 1.0.2, decided 2026-11-23)

- Every framework message, error or warning, in `vite build`, `vite dev`,
  the browser and the production server, comes from one registry: a code,
  what happened, the fix, and a link to the code's generated page under
  `/errors/<code>`. Thrown errors carry `error.code`.
- `errorFormat` in `droplets.config.ts`: `"agent"` (the default), a block of
  labelled lines a coding agent or a script reads, or `"human"`, one line.
  Any other value fails the build.
- The registry's export for the docs generator is internal and undocumented.
  `create-droplets` keeps its own messages.

## `render.timeout`: a deadline for a droplet's loads and render (built in 1.0.2, decided 2026-11-19)

- `render: { timeout }` in `droplets.config.ts`, in milliseconds, `5000` by
  default: a UI that waits longer is already harmful. An integer from `0` to
  `2147483647`, or `Infinity` (no timeout signal at all:
  `AbortSignal.timeout(Infinity)` throws, and Node fires a delay above
  2^31-1 after 1 ms); anything else fails the build, naming the range.
- `0` waits for no promise (settled ones pass), so a load that awaits real
  I/O almost always lands on `+error`; documented.
- The deadline covers the droplet's loads and render only, for the fragment
  and `_data`: after `handle`, the props schema, an action, the form result
  check and the prerendered lookup.
- The runtime's own controller fires a branded `TimeoutError`
  (`Symbol.for("droplets.render-timeout")`). The loads' `event.request` is a
  copy carrying that signal, from `request.clone()` while the body is
  unread, so `handle` after `resolve` and `transform` still read the
  original's body.
- Once the signal fired, whatever the load throws becomes `504`, error
  `{ status: 504, message: "Gateway Timeout" }`: the fragment renders
  `+error.*` with that status, `_data` answers `504 { error }`, which the
  element takes like a `500`. `+droplet.server.ts`'s `handleError` is
  skipped. A production server logs nothing; `vite dev` warns.
- Renders prerendered by `vite build` get no deadline.
- A behaviour change: loads over 5 s answer `504` unless `render.timeout` is
  raised (the 1.0.2 changeset). Hosts accept a `504` like a `500` and wait
  longer than the timeout.

## Prerendered renders as static files (built in 1.0.2, decided 2026-11-12)

- An entry may name a `file` (`{ props, file: "page-2" }`): lowercase
  kebab-case, unique among the droplet's entries; a bad or repeated name
  fails the build.
- The render is written to `dist/client/assets/prerendered/<id>/<file>.html`
  only when `location` and `host` are both set, so it holds no token;
  otherwise no file is written and the build warns once. A render that fails
  at build writes no file.
- The files are served like the build's other files, never through
  `handle`, with `fragmentCacheControl` and `Access-Control-Allow-Origin: *`;
  on Cloudflare a rule in the generated `_headers` carries the headers and
  Static Assets serve them without the Worker.
- A CDN rule may map a query (`?page=2`) to the file; `_redirects` cannot
  match a query, a zone rule can.

## `no-transform` on fragments (built in 1.0.1, decided 2026-11-12)

- Fragments and `_data` answers carry `Cache-Control: no-transform`: it is in
  the default `fragmentCacheControl` and added to any other value, so a proxy
  that rewrites HTML does not append scripts after the droplet element.

## `/index.js`, `/env.js` and the build's files (built 2026-11-11)

- `/index.js` is a static file of the build, `no-store`: the location
  record, `import "./env.js"` (only when runtime public variables exist) and
  a static import of the hashed entry. `vite dev` serves a dynamic one.
- `/env.js` is a route holding only the declared runtime public values; it
  reads nothing from the request. `public, max-age=600` by default;
  `DROPLETS_ENV_MAX_AGE`, read per request, sets the seconds (`0` sends
  `no-store`, an invalid value keeps the default, `vite dev` warns). A
  reserved path.
- `public/` is served at `/assets/public/*`, so a host's one `/assets/*`
  proxy rule covers it. `publicCacheControl: string | false` in
  `droplets.config.ts` (default `"no-cache"`, revalidated with `ETag` and
  `304`) sets its `Cache-Control` on every adapter.
- `handle` never runs for the build's files (`/assets/*`, public files
  included, `/index.js`, `/index.css`, `/env.js`), as in SvelteKit.
  Sensitive files belong behind signed URLs, not behind auth on assets.
- Every URL a droplet emits for its own files (imported assets, `public/`,
  CSS, JS) is on the droplet location, prefix included: on the server from
  the request's location, in the browser from `import.meta.url`. Never a
  root-relative `/assets/…` constant.
- Cloudflare: no `run_worker_first`. The adapter generates
  `dist/client/_headers`: its own block first (CORS `*` on the files), the
  project's root `_headers` after it; a project rule that replaces a header
  starts with `! Cache-Control`.

## The environment variables, and logging (built 2026-11-12)

- The framework reads exactly these: `DROPLETS_TRUSTED_ORIGINS` (per
  request, added to `trustedOrigins`), `DROPLETS_SECRET`,
  `DROPLETS_ENV_MAX_AGE`, `PORT` and `DEV_DROPLETS_LOG`. None for dev or
  HMR: `dev.strategy` comes from the config, the dev tool or
  `index.js?strategy=`.
- `PORT` is read by the production server only; `vite dev` takes its port
  from Vite's `server.port`, else `dev.server.port`.
- The logger belongs to `vite dev` and `vite build` (`DEV_DROPLETS_LOG` sets
  its level) and never reaches a production bundle. A production server logs
  real errors only, with plain `console.error`. Every warning on the runtime
  path (config warnings, an untrusted location header, a malformed
  `x-droplet-props`) is behind `import.meta.env.DEV`. The logger is exported
  from `@dropletsjs/droplets/vite` for adapters, undocumented.

## Render flags, and what fails a build (built 2026-11-11)

- `ssr`, `hydrate` and `prerender` live only in the droplet's component,
  `+droplet.<ext>` (Handlebars in its own `+droplet.*` file). A flag
  exported from `+droplet.ts` or `+droplet.server.ts` is ignored without a
  word: those files are not read for flags.
- The contract is tight, but the build fails only where it cannot produce a
  correct output: server code reached from a client bundle, and another
  framework's files or packages in a droplet, each refused with the import
  chain; plus inputs it cannot do without, each with a message that names the
  fix. An export the framework does not read is ignored.
- A droplet may import another droplet's files of the same framework (`a`
  renders `b/+droplet.svelte`); duplicated client code is the author's
  choice.
- The Handlebars flags comment is the framework's own syntax inside a
  string, so a typo, a non-literal value or a flag line in another comment
  fails the build: nothing else would signal it.
- A script droplet (`+droplet.script.ts`) is client only, whatever it
  exports: `ssr` false, hydrated at once, never prerendered; its default
  export still gets `(data, el)`. Each exported flag warns once per file in
  `vite build` and `vite dev` and is ignored, never fails the build. Other
  exports are ignored silently, and so is a host's
  `data-droplet-hydrate="false"`.
- Load files are `.ts` or `.js`.

## One vocabulary for markup (built 2026-11-12)

- Every markup attribute the framework reads or writes is `data-droplet-*`,
  `data-droplet` the id, so none clashes with another script's `data-*`.
  Request headers are `x-droplet-*`, response headers `x-droplets-*`.

## Redirects: one bound for every answer (built 2026-11-12)

- Every redirect a droplet answers (an action, a load, `transform`, `handle`,
  a `+server.ts` route), for a JSON answer as for an HTML one, passes the
  action's bound: an absolute target on the request's own origin, the
  location's, a `trustedOrigins` entry or `host`; else `400`. `"*"` never
  counts.
- A `host` that `handle` sets on the event stays unbounded: it is the
  owner's code.

## `hydrate = false`: plain HTML (built 2026-11-12)

- A `hydrate = false` fragment carries no context payload (no
  `<script data-droplet-payload="context">`, no context attribute): plain
  HTML only.
- An enhanced form's re-render in such a droplet takes props and page from
  the form's action URL (props in the query, `__droplet_return`), the same
  source as the post without JavaScript. The dev remount gets what it needs
  from a dev-only source.

## Form results (built 2026-11-19)

- A result carried back without JavaScript that does not match (another
  build, a missing action, a bad signature) is dropped, and the droplet
  renders without `form`; `vite dev` warns (`form-result-dropped`), a
  production server says nothing.
- A result carries only what the action returns; the submitted fields are
  never added (the URL is signed, not encrypted). The docs show
  `fail(400, { email: data.get("email"), missing: true })`, never the
  password.
- The docs recommend `redirect()` for a success that matters (login,
  payment, a cart that renders updated) and `return` / `fail()` only for a
  result shown on the same page.
- `form` is a component prop; `LoadEvent` has no `form`.
- After an action the loads run again, with or without JavaScript. Without
  it, the redirect renders the page anew (the server keeps no state). With
  it, after every enhanced answer that is not a `redirect()`, success and
  `fail()` alike, a hydrated droplet refreshes through `_data`: the load
  stays the one source of state.

## Releases (decided 2026-11-12)

- The first release is `1.0.0`. The public packages version together as one
  fixed changeset group, with no pre mode; a user-facing change carries a
  changeset.
- Examples are standalone: nothing in the repository depends on them, they
  are not part of the workspace, and they declare the published ranges
  (`@dropletsjs/*` at `^<version>`, tools at the catalog's ranges), checked
  by a test.

## Host examples (decided 2026-11-15)

- Host examples show that Droplets integrates with any stack: breadth is the
  message, sameness the proof. A host goes in when it is the best-known in
  its language.
- Folders stay flat (`examples/hosts/<name>`); the docs group hosts by
  language, fed by one manifest, `examples/hosts/hosts.json`.

## The droplet location: `x-droplet-location` and the forwarded headers (built 2026-11-11)

- The request header that names the droplets server's public location is
  `x-droplet-location`. Naming rule: request headers singular
  (`x-droplet-*`), response headers plural (`x-droplets-*`).
- One location per request, the first candidate that parses and is
  trusted: `x-droplet-location`; the first element of `Forwarded`; the first
  `X-Forwarded-Proto` + `X-Forwarded-Host` (+ `X-Forwarded-Port`); else the
  request's own origin. The forwarded ones take the prefix from
  `X-Forwarded-Prefix`. First values, because later proxies append.
- Trust: a header's origin must be the request's own or in
  `trustedOrigins` / `DROPLETS_TRUSTED_ORIGINS`. One list for both jobs
  (form posts and location headers): a proxy's public origin is where the
  host pages are too. With the allow-list, reading the forwarded headers is
  safe and a plain reverse proxy needs no custom header.
- `"*"` in `trustedOrigins` trusts any location: the owner's call, documented
  ("Trusting any location") and warned about once at start, never refused.
  The general rule: give the owner the knobs and the advice, don't enforce.
- A prefix starts with `/`, has no `//`, `\`, `..`, `?`, `#` or control
  characters, is at most 256 characters, and keeps the origin when joined;
  otherwise it is dropped (URL hygiene, applied with `"*"` too).
- `event.host` does not read the forwarded headers: body `host`, `Origin`,
  then the location's origin.
- `Vary` lists the location headers, but CDNs ignore `Vary` on custom
  headers: the allow-list is the guard.

## `location` and `host`: computed per request, or fixed at build (built 2026-11-11)

- Without `location`, the location is computed per request (above). With
  it, a build writes it into the server bundle and every request's location
  is that value: no location header is read, and `Vary` keeps `origin` alone.
  One build serves one location.
- Without `host`, `event.host` comes from the request. With it, `event.host`
  is that origin, plus the reported page's path and query only when the page
  is on it; `Origin` is no fallback. It joins the origin check and the
  redirect allow-list, never location trust.
- Prerendering renders an entry without its own `host` for `host` of the
  config, stored under the origin alone.
- With both set, nothing is per request: no token in the bundle or the
  renders, no rewrite of any answer, and the replacing code
  (`runtime/host-tokens.ts`) is not bundled. It reaches the app only through
  `virtual:droplets-config`, as an internal option.
- `vite dev` ignores both and computes them per request.
- With `location` set, `vite preview` and `wrangler dev` serve URLs the
  server writes on the real location.
- With `host` set, a form posted without JavaScript from a prerendered
  render returns to the page the render was made for: the path is filled in
  per request, the query is not. Documented: don't prerender that droplet,
  or name the page in the entry.

## `dev.strategy: "hmr"`: the framework's own HMR, never a reload (built 2026-11-11)

The host's page is not ours, so a dev edit must never reload it. `hmr` is
the default; `remount`, `reload` and `manual` are the others, and
`index.js?strategy=` takes each of them.

- **Classifying an edit.** The plugin's `hotUpdate` runs once per edit (the
  client environment, which Vite runs first) and sends one
  `droplets:update` per droplet, with `kind`. It is `contract` when the
  registry's `ssr` / `hydrate` / `prerender` differ from before the edit,
  carrying `before` and `after`. It is `load` for `+droplet.server.ts`,
  `+droplet.ts`, a server-only file, or a module only they reach. Anything
  else is `component`. The payloads are plain data; the page reads them with
  `Object.hasOwn`, known droplet ids only, and only from the server that
  served its `index.js`.
- **Component edits** stay with Vite and the framework: React Fast Refresh,
  Prefresh (compiled in the Preact renderer's own transform, never Vite's
  shared `oxc` options), plugin-vue, vite-plugin-svelte and solid-refresh.
  Each droplet's client module accepts its component and error page as the
  last boundary. An update that no framework module takes stops there
  instead of becoming a full reload. The client module then dispatches
  `droplets:hot-fallback`, and the element remounts in place: Lit, Hono JSX,
  Handlebars, script droplets, or a Fast Refresh that gives up. A Svelte
  module accepts its `default` export only, so its update reaches the
  client module too. The loader drops that second update when the module
  took the edit itself (`vite:beforeUpdate`).
- **Load edits** run the loads again (`_data`, then `+droplet.ts`) and hand
  the result to an optional renderer hook, `update(instance, props)`, in the
  renderer's `clientDev` module. The plugin imports that module only under
  `vite dev` and in builds that are not for production (vitest's), so a
  production build never carries it. The instance keeps its state; without
  the hook the element remounts. Every framework renderer in the repo has
  one; a script droplet runs its cleanup and its function again.
- **Contract edits** leave the droplet as it is. `contractNotice` and
  `hydrateAction` in `runtime/dev-contract.ts` are the decision table: a
  notice per change, **Reload page** for `ssr` → true and `hydrate` → false,
  and a live hydrate for `hydrate` turning on. Between hydrate modes, an
  element still waiting waits in the new mode and a hydrated one only gets a
  console line. `prerender` points to `vite preview`.
- **Notices** go to `DropletsDevTools.notify` when the dev tool is on the
  page. Otherwise they go to a small toast stack of core's own, in a shadow
  root (`<droplets-dev-notifications>`). A notice with a button is an
  `alertdialog`, one without is a `status`. Each can be dismissed, at most
  three show, and a repeat replaces the earlier one by key (droplet and
  flags). Each also writes one console line. A `hooks.client.ts` edit is
  such a notice too.
- **Other strategies** keep working by dropping Vite's module updates for
  a held edit in `vite:beforeUpdate` (stylesheets aside). The element then
  follows `droplets:update`.
- **Kept out of a build:** all of it lives in `runtime/dev-element.ts`. The
  entry installs it on the element's prototype with one
  `if (import.meta.env.DEV) installDevElement(…)`: it adds `update` (the
  remount) and `devElements`, and wraps the element's steps (`_start`,
  `_waitFor`, `_importModule`, …) for the strategies, the notices, the dev
  tool and the dev-only warnings. The class body carries none of it; the
  members it reaches are `_…` rather than `#private`, which a prototype
  cannot reach. The module does nothing at its top level, so a production
  build drops the call, the module and what it imports (`dev-contract`,
  `dev-notify`, `virtual:droplets-dev`). The client modules' HMR fallback
  and `update` are generated for dev only, React's Fast Refresh export hook
  is under `import.meta.env.DEV`, and `dev` of the config resolves apart
  (`resolveDevConfig`), so a production server never carries it.
  `tests/dev-mixed/test/production.test.ts` builds every renderer for
  production and fails on any dev marker or dev module in the output.
- **Limits:** Svelte 5 and solid-refresh create the component again, so
  its local state starts over. A Vue `<script>` edit does the same. A
  `prerender` change shows only in a build.

## `host`: where a droplet renders (built 2026-11-09)

Two words, two things:

- **location**: where the droplet *lives*, the droplets server as the
  browser reaches it. On the server the resolved location (see "The
  droplet location" above: `x-droplet-location` and the forwarded headers
  against an allow-list, else the request's origin), the
  URL `/index.js` was loaded from in the browser, `droplet.url()` from
  `$droplets/drop`. Markup never says where to load code from.
- **host**: where the droplet *renders*, the host page. `event.host: URL` on
  `RequestEvent` (so `handle` and `+server.ts` have it), `LoadEvent`,
  `TransformEvent` and `DropletLoadEvent`. The droplet events carry no
  `url` (`request.url` is the fragment's own URL; `RequestEvent.url` is for
  `handle` and `+server.ts`).

On the server `host` is taken the classic way, no trust list: the `host` of
a render request's JSON body (`{ host, props }`, `{ context: { host, props } }`),
then `Forwarded`, then `X-Forwarded-Proto` + `X-Forwarded-Host`, then
`Origin`, then the request's own origin. Headers carry no path: `/`. `handle`
may replace it (`event.host = new URL(whatever)`), e.g. from `Referer` or
`X-Forwarded-Uri`; loads, `transform` and the context sent to the browser see
what `handle` left; `hostFrom()` from `$droplets/server` checks a candidate
the way the default is checked. In the browser the universal load gets the
page (`window.location` without its hash), read once at mount (not reactive
to SPA navigation). The browser never forwards the page's query string to
`_data`: props travel in the body's context only (a POST never takes props
from its query). The wire context carries `host` and goes back
to the server as it came, so `_data` loads see the host the fragment was
rendered for.

Prerendering: `entries` returns events, `{ props?, host? }`. An entry renders
for its `host`, else `host` of `droplets.config.ts`, else host-agnostic. Host-agnostic renders get a stand-in: `origin` →
`__$DROPLET_HOST$__`, `pathname` → `__$DROPLET_PATH$__`, `href` /
`toString()` / `toJSON()` → both; any other URL field throws
`HostUrlPropsErrorInPrerender`, recorded on the render so a `try`/`catch`
cannot hide it, and the build stops (it skips `handleError` and is never
stored as `+error.*`). Per request, before the user's `transform`, the
framework replaces the tokens with the real `host`: in the HTML
(attribute-escaped), in the inline data (JSON-escaped), and in their
`encodeURIComponent` forms. The store key is the `propsKey`, plus
`origin + pathname` for a render made for a known host; a request gets the
render for its host, else the host-agnostic one, else a live render. A
fixed-host render is never served to another host.

## Form actions in `+droplet.server.ts` (design; steps 1–5 built)

Mirror SvelteKit: `+droplet.server.ts` exports `load` and `actions`; the
component gets `data` and `form` (the result of the last action, as in Kit).

```ts
export const actions = {
  default: async ({ request, cookies, host }) => { … },
  add: async ({ request, locals, cookies }) => {
    const form = await request.formData();
    if (!form.get("sku")) return fail(400, { missing: "sku" });
    await cart.add(cookies.get("cart_id"), form.get("sku"));
    return { added: true };
  },
};
```

```svelte
<script lang="ts">
  import { actionUrl } from "$droplets/form";
  import { enhanceDropletForm } from "@dropletsjs/renderer-svelte/form";
  import type { DropletActions } from "./$types";
  let { data, form } = $props();
  const add = actionUrl<DropletActions>("add");
</script>

<form method="post" action={add} use:enhanceDropletForm={{ action: "add" }}>…</form>
```

### Routing: one route, dispatched by content type

`POST /droplets/:id` already renders with a JSON body. The content type
decides:

| Request | Runs |
| --- | --- |
| `application/json` | the render, as today: `{ host, props }` from the body |
| `application/x-www-form-urlencoded` or `multipart/form-data`, no `?/name` | `actions.default` |
| the same, with `?/name` | `actions[name]` |
| a form for an action the droplet does not export | `405`, as Kit |
| `text/plain` (a form `enctype` too) | `415` |

- `name` resolves with `Object.hasOwn` against the exported object only;
  `__proto__`, `constructor`, `prototype` are rejected. The client never
  chooses a module, a path or anything dynamic.
- Props come from the query string or `x-droplet-props`, never from the form
  body. The same `handle`, `locals`, CORS and props schema as `load`.
- After an action, the loads run again (as Kit after a success), and the
  component renders with `form`. `fail(status, data)` and `redirect()` come
  from `$droplets/server`, next to `error()`.
- `form` reaches every renderer, Handlebars included (`{{form.missing}}`);
  `./$types` generates `ActionData`.

### Where the form posts: `actionUrl()` (built in steps 3–4)

- One neutral URL: `${location}/droplets/<id>?/name&<props>` (`location` as
  `$droplets/drop` has it: the resolved location on the server, `/index.js`'s URL in the
  browser). The same string on the server, in the browser and in a
  prerendered render, where `location` is a token
  (`__$DROPLET_LOCATION_<nonce>$__`) replaced per request in the same step
  as the `host` tokens. No hydration mismatch, nothing to switch on mount.
- The URL does not say how to answer; the request does. `accept:
  application/json` (an enhanced form, any script) gets the result as JSON;
  anything else is a native navigation, answered Post/Redirect/Get (step 5,
  below).
- `actionUrl(name?)` in `$droplets/form`, in every framework, typed per
  droplet with `DropletActions` of `./$types`. In the browser it knows the
  render only synchronously: called as the component sets up
  (`useState(() => actionUrl())` in React and Hono JSX), or given
  `{ droplet, props }`. Handlebars has `{{action "add"}}`.

### With JavaScript: `enhanceDropletForm` (built in step 4)

Opt-in per form, as Kit's `use:enhance`; the element intercepts nothing on
its own. `enhanceDropletForm(form, options?)` in `$droplets/form` (vanilla,
returns its cleanup), wrapped by each renderer's `/form`: a Svelte action
and a Solid directive (`use:enhanceDropletForm`), `useEnhanceDropletForm`
for React, Hono JSX and Vue; `data-droplet-enhance` on a form, bound by
`/index.js`, for Handlebars or any droplet. It:

- intercepts only a `POST` to its own droplet's action, by exact origin and
  path against the hosting element's location and id;
- sends `new FormData(form, submitter)` (`formaction`, `formenctype`
  honoured) with `accept: application/json` and `redirect: "manual"`;
- parses the answer with `JSON.parse` and checks its shape;
- by default calls the element's `updateForm(form)`: a hydrated droplet
  renders again with `form` and fresh data (its loads as a `_data`
  refresh); a `hydrate = false` droplet gets its fragment re-rendered with
  `form` (a JSON render that carries `form`) and swapped in;
- follows a redirect with `location.assign`, http(s) only;
- ignores a second submit while one is in flight.

Options: `action` (a name of `DropletActions`; the others are left to the
browser), `onSubmit({ form, formData, cancel })`, `onResult({ type, status,
data, update })` with `data` typed by the action.

After every enhanced action, `droplets:action` is dispatched on `window`,
with `detail: { droplet, action, type, status, data }` (`type` is
`success`, `failure` or `redirect`; `data` a plain JSON copy, never a
reference or a function). Other droplets listen for it and refresh: the
cart badge after `?/add` in a non-hydrating product page. Without
JavaScript there is no event, and none is needed: the PRG reload renders
every droplet afresh.

### Without JavaScript: Post-Redirect-Get to `host` (built in step 5; see its notes)

A classic POST (one that does not accept JSON) navigates the browser to the droplets
server, which renders a fragment, never the host's page. So the answer is
always a `303` back to the host page:

- same origin (the host proxies `/droplets`): the browser's `Referer` is the
  full page URL;
- cross origin without a proxy: `Referer` is cut to the origin, so
  `actionUrl()` carries the page (`host`, as the render knew it, through
  `handle`) in the action URL;
- no usable target: the droplet renders its own page on its origin with the
  result and a link back.

`redirect(303, "/admin")` from an action resolves against `host`, not the
droplets origin. The target is validated with `trustedOrigins` (the same
origin always passes); otherwise the droplet's own page with a link back.

The action's result rides on the redirect as
`__droplet_form_<droplet>_<build>=<payload>`, one key per droplet, so
several droplets' forms on one page each get theirs:

- `payload` is `{ status, data, exp }` as base64url, plus an HMAC-SHA256 of
  it with `DROPLETS_SECRET`, through WebCrypto (every runtime, no
  dependency). Valid 5 minutes; afterwards, or when the signature does not
  match, it is ignored and the droplet renders without `form`.
- About 2 KB at most; a larger result is not carried (a warning in dev).
- Without `DROPLETS_SECRET` the result is not carried, and the server logs a
  warning at startup.
- The `__droplet_form_` prefix is reserved: never a prop.
- Host contract: forward the page's query to the fragment fetch.
- Only for submits without JavaScript: with JavaScript, the intercepted
  fetch gets the result as JSON.

### Decided

- **Repeated droplets with identical forms on one page are the host's
  responsibility.** The action result applies to every instance of that
  droplet on the page; documented, no instance key.
- **CSRF** (built in step 1): an `Origin` check on form-content-type
  `POST`/`PUT`/`PATCH`/`DELETE` (they are simple requests, no preflight) to
  `/droplets/*` and `/api/*`, against a configurable `trustedOrigins` option
  (plus `DROPLETS_TRUSTED_ORIGINS` at runtime);
  the request's own origin and its location's are always allowed, anything else,
  or no `Origin`, answers `403`, as Kit's `csrf.checkOrigin`. An unsafe
  request with no content type is refused too when it has an untrusted
  `Origin`. The same list validates the redirect target after an action (no
  open redirect).
- **Cookies** (built in step 1): SvelteKit-style `event.cookies`
  (`get`, `getAll`, `set`, `delete`, `serialize`) on the event of `handle`,
  `+server.ts`, and actions when they come. `load` and `transform` read
  only (`ReadonlyCookies`; `set`/`delete` throw).
  Using cookies while prerendering throws `CookiesInPrerenderError` and stops
  the build, as the host stand-in does. A `Set-Cookie` on a fragment fetched
  server-side reaches the host's server, which forwards it to the browser.
- **Body limits** (built in step 1): JSON, form, multipart and
  `x-droplet-props`, configurable; `413` (`431` for the header).
- **The no-JS result**: the signed `__droplet_form_<droplet>_<build>` key
  above.
- **Enhancement is opt-in**: above (step 4).

### From the shop design (gaps to cover)

- Multipart bodies need a size limit large enough for an admin image upload,
  or the upload goes to `/api` first and the form sends the key.
- `trustedOrigins` must list every host origin (the demo has nine).
- `__droplet_form_*` is reserved like the other framework query keys and
  never a prop.
- Hosts mounted under a prefix (WordPress `/shop/`) need a base path for the
  links a droplet writes; `host.pathname` covers reading it, not writing
  under it.

### Lessons from React2Shell (CVE-2025-55182): a checklist

The RSC Server Actions endpoint deserialised a rich, client-supplied payload
(module references, special types) and let it decide what ran. Steps 2–5
must satisfy each rule below, and test it:

- [x] **Data only from the client.** `FormData`, or plain `JSON.parse`. No
  `devalue`, superjson or Flight, no `$` references, no revivers that build
  objects. Responses are plain JSON.
  Checked by: `apps/demo/test/server.test.ts` ("plain data only"); the
  plain data rule in the root `AGENTS.md`.
- [x] **The client never chooses code.** (step 2: `findAction` in entry-server.) An action is found with
  `Object.hasOwn(actions, name)` and `typeof actions[name] === "function"`,
  and `name` must match `^[A-Za-z_][\w-]*$`. `__proto__`, `constructor`,
  `prototype`, `toString` and `hasOwnProperty` answer `404`. The droplet
  registry is a `Map` built at build time, never `obj[id]`.
- [x] **Order.** (step 2) Resolve the droplet, then the action, and only then read the
  body. A droplet without `actions` never parses a form body (`405`).
- [x] **No merging** (step 2) of client input into internal objects (`Object.assign`,
  deep merge). Input arrives as an argument and the action validates it.
- [x] **`__droplet_form_*` is verified before it is parsed.** (step 5) The HMAC is
  checked, in constant time, before `JSON.parse` sees the payload.
- [x] **The context the client sends back, `{ host, props }`, is data.**
  `host` goes through `new URL`, props through the schema.
  Checked by: `parseHost` in `packages/droplets/src/runtime/host.ts`
  (`webUrl` in `runtime/web-url.ts`: `new URL`, `http:`/`https:` only),
  `validateProps` (the `props` schema) in `runtime/app.ts`;
  `packages/droplets/test/runtime/security.test.ts` ("leaves
  Object.prototype alone for __proto__ in the body, the query and
  x-droplet-props", "never lets a host that is not a web URL through").
- [x] **Size limits** (in place since step 1). Errors leave only through
  `handleError`, never with a stack.
  Checked by: `packages/droplets/test/runtime/security.test.ts` ("body
  limits"), `packages/droplets/test/runtime/app.test.ts`
  ("createDropletsApp: handleError").
- [x] **Negative tests:**
  - the `?/__proto__` family;
  - `{"__proto__":{"polluted":1}}` through the body, the query and
    `x-droplet-props` leaves `({}).polluted` undefined (props today: covered
    by `test/runtime/security.test.ts`);
  - tampered or expired tokens are ignored;
  - odd multipart field names.

  Step 2 covers the `?/__proto__` family, `__proto__` form fields and query
  keys, a non-plain `actions`, and `405` with the body unread
  (`test/runtime/actions.test.ts`, the conformance kit); step 5 the token
  tests (`test/runtime/form-token.test.ts`, `actions.test.ts`, the kit).
  Checked by: `packages/droplets/test/runtime/actions.test.ts` ("404s
  __proto__, constructor and other names the pattern refuses, end to end":
  `__proto__`, `constructor`, `prototype`, `toString`, `hasOwnProperty`;
  "lets __proto__ form fields and query keys pollute nothing"; "runs the
  action ?/name names, from a multipart body too"),
  `packages/droplets/test/runtime/form-token.test.ts`.
- [x] **The PRG token.** (step 5; the action is inside the MACed payload,
  checked against the droplet's exports after verifying; `exp` may run 60 s
  past the 5 minutes for clock skew between instances) The MAC covers droplet + build + page
  (`origin + pathname`, the follow-up) + action name, not only the payload:
  a token from one droplet, action or page is worthless for another. Verify with `crypto.subtle.verify` (constant time), never by
  comparing strings. Cap the token's length and check its shape (base64url,
  one `.`) before verifying. Bound `exp` (not more than 5 minutes ahead of
  now). Clamp `status` to 400–599 for `fail()`, 200 for success.
  `DROPLETS_SECRET` must be at least 32 bytes; shorter or missing, the
  feature is off, with a warning at startup.
- [x] **The redirect target.** (step 5) Validate by the exact parsed origin
  (`new URL(target).origin` in `trustedOrigins` or our own), never by a
  prefix or a substring. Strip any `__droplet_form_*` already in the target's
  query before adding ours (and, the follow-up, any `?/name` and
  `__droplet_return` key; never a page under `<location>/droplets/`).
- [x] **Content type.** (step 2; `text/plain` answers `415`) A JSON body with `?/name` answers `400`: actions
  take `FormData` only.
- [x] **The request decides, not the URL.** (step 4) `accept:
  application/json` gets JSON; anything else is answered Post/Redirect/Get.
- [x] **Cookies are set** (step 2) only in actions, `handle` or `+server.ts`; loads
  and `transform` keep `ReadonlyCookies`.
- [x] **Docs for hosts:** cookies need same-origin (a proxy) or a host that
  forwards `Set-Cookie` and `Cookie`; a host never forwards `Domain`. A host
  fetching fragments or posting actions server-side uses
  `redirect: "manual"`: following a redirect is an SSRF.
  Checked by: `apps/docs/src/content/docs/guides/security.md` ("Cookies":
  no `Domain`, `redirect: "manual"`), `integrate/any-stack.mdx` ("The
  headers, in and out", "Security checklist"), `integrate/client-only.md`
  ("4. Or insert the fragment", "Same origin through a proxy"),
  `integrate/hosts/astro.mdx` ("The pattern in Astro").
- [x] **`"*"` never counts for the PRG redirect.** (step 5) `trustedOrigins: ["*"]`
  trusts every origin for the `Origin` check, never as a redirect target
  (that would be an open redirect). For the redirect an empty list means the
  server's own origin only, although for `host` an empty list means
  unbounded: the asymmetry is on purpose and the docs say so. The target
  must also pass `webUrl()` (`http:`/`https:` only).
- [x] **The PRG token carries no sensitive data, and is bound to its page.**
  (Step 5 documents "display only" and strips older keys; the follow-up
  binds the MAC to the page's `origin + pathname` and documents what
  `fail()` data may hold.) An attacker can submit the form themselves, take
  the minted `__droplet_form_*` URL and send it to a victim, who then sees
  attacker-chosen `fail()` data as their own form state ("Your order
  failed, call …"): phishing by a minted result. The page binding keeps a
  result minted for one page off every other page of a trusted origin; the
  rest is documentation: `form` is display-only, never authorization state,
  never secrets; `fail()` data is field names and message codes, not the
  submitted values (the JSON is readable without the secret, and rides in
  the URL, history, logs and `Referer`), and it shows again on a reload for
  five minutes. Strip foreign and expired `__droplet_form_*` keys before
  redirecting, so the URL does not grow with every submit.
- [ ] **Parked: binding the PRG token to a session.** Opt-in, for proxied
  same-origin deployments only. The MAC would cover a session cookie (a
  name the action declares) and a token presented without that cookie
  would be ignored. Not by default, and not for cross-origin hosts: there
  the droplets server's cookie is read from an embedded fetch (the element
  fetching `_data` or the fragment from the host page's origin), where
  browsers partition or block third-party cookies, so the binding would
  drop genuine results. Only a page served under the droplets server's own
  origin (a proxy) sees the cookie on both the post and the render.
- [x] **Submit interception rules.** (step 4, `runtime/enhance.ts`, opt-in
  per form) An enhanced form takes over a submit only when the
  submitter's `formaction`, else the form's `action`, resolved against
  `document.baseURI`, matches the droplet's location by exact origin and path
  (`<location>/droplets/<id>`), never a prefix; `formaction` on the submitter
  wins over the form's `action`. Forms inside the host's slot content
  (`[data-droplet-slot]`) and inside a nested droplet belong to someone else and
  are left alone; so are submits with a `target` other than `_self` or that
  another listener already `preventDefault()`ed. Cross-origin hosts: the
  `FormData` fetch is a simple request, so the host's origin must be in
  `trustedOrigins` for the `Origin` check; cookies need
  `credentials: "include"`, an explicit `cors.origin` list with
  `credentials: true`, and `SameSite=None; Secure` cookies. Say so in the
  host docs, not per integration. Built with the `_data` fetch's
  credentials (the default, same-origin); `include` waits for those docs.
  Unit tests: cross-origin, a `javascript:` `formaction`, a look-alike
  prefix, the slot and nested droplets.
- [x] **Location poisoning of `actionUrl()`.** A negative test: an
  untrusted location header never reaches an action URL (it is ignored);
  a cacheable fragment with an action URL varies on the
  location headers.
  (Built in step 3: the conformance kit and `app.test.ts`, prerendered and
  live.)

### Steps

1. Built: `trustedOrigins`, the `Origin` check, body size limits,
   `event.cookies`.
   - Built with it: validated location header and `host` (http/https only),
     `/index.js` as the browser's location,
     `private, no-store` fragments (`fragmentCacheControl`),
     `DROPLETS_TRUSTED_ORIGINS`, read-only cookies in loads, a generic
     production error, nonced prerender tokens, `Map`/`hasOwn` lookups.
   - Also built: `setHeaders` in server loads (default stays
     `private, no-store`), `Vary` on the host headers on every fragment and
     `_data` answer, GET `_data` documented as the public, cacheable read.
2. Built: actions on the server: content-type dispatch, `default` and
   `?/name`, `fail` and `redirect`, `form` in the six renderers,
   `ActionData`. Actions get `setHeaders` too, with the load's rules (each
   header once, no `set-cookie`, none on an error answer). How it differs
   from the plan above:
   - Without `DROPLETS_SECRET` a native submit gets the fragment, as any
     request that does not accept JSON.
   - The answer is chosen by `Accept` alone: `application/json` gets
     `{ type, status, data? | location }`, anything else the fragment
     rendered again with `form` (or a `303` for a redirect). A JSON failure
     answers with the failure's status, a JSON redirect with `200` (the
     client follows `location` itself).
   - `fail()` may be thrown as well as returned, as `redirect()`.
   - Data outside the payload contract (a class instance, a function,
     `NaN`, a cycle, deeper than 64) answers `500`, the reason in dev only;
     see "The payload contract" above.
   - More than one `?/name` answers `400`; an `actions` that is not a plain
     object answers `500` (a bug in the droplet, not the request).
   - A relative `redirect()` resolves against `host`; for a plain form
     that is the page's origin (`Origin`), as no context comes with it.
3. Built: `actionUrl()` with its location token and `{{action}}` in
   Handlebars. How it differs from the plan above:
   - A renderer's form helpers come from its `/form` subpath
     (`@dropletsjs/renderer-svelte/form`), not the package root:
     the root is the Vite plugin factory, which imports Node and Vite and
     must not reach a component's bundle.
   - The props that are strings, numbers or booleans ride in the action URL
     (`?/add&productId=p1`), reserved keys never: the action and the
     render after it need them, and a form without JavaScript has no other
     way to send them. Other props do not travel; documented.
   - `actionUrl(name?, { droplet?, props? })`: `droplet`/`props` outside a render (it throws without
     them). In the browser it knows the render only while the renderer's
     `mount`/`hydrate` runs synchronously (a `globalThis` slot around the
     call); on the server it reads the request store, which also holds
     the droplet rendering. A name that is not `[A-Za-z_][\w-]*` throws.
   - The location token is `__$DROPLET_LOCATION_<nonce>$__`, in every
     build-time render (with a host or without), so every render stores
     its nonce; `$droplets/drop`'s `droplet.origin` reads it at build too,
     so a prerendered render never holds the build's origin.
   - Both render contexts carry `actionUrl`. `renderError` takes the
     droplet's props too, for an error page's forms.
   - Renderer packages are in `SERVER_NO_EXTERNAL`: `/form` is bundled with
     the renderer's server module.
   - The conformance kit's guestbook is prerendered, has a second form
     (`leave`) and an `echo` action.
     The hydration check collects `console.error`/`warn`, which the
     production builds of the engines print little of.
4. Built: the enhance step, as above. `enhanceDropletForm` and the
   wrappers, `data-droplet-enhance`, `droplets:action`, `DropletActions`.
   How it differs from the plan above:
   - Opt-in per form, not the element's automatic interception: a form a
     droplet did not enhance posts natively.
   - The element's surface is two methods, `actionTarget()` and
     `updateForm(form)`; a JSON render takes `form` in its body, for the
     `hydrate = false` swap.
   - An update renders the component again: state it keeps for itself
     starts over. `onResult` can apply the result without it (the shop's
     cart does).
   - In the browser `actionUrl()` needs the render synchronously:
     React and Hono JSX re-renders, Suspense retries and client-only mounts
     capture it with `useState`, or pass `{ droplet, props }`.
     `ClientRenderContext.rendering(fn)` lets a renderer run a deferred
     mount as part of the render (Svelte's `mountSettled`).
   - Solid's hydration keys start with the render id, the same on both sides
     (the first is `<renderId>00` on Solid 1.9, `<renderId>0` on Solid 2).
   - The conformance kit: `enhance: "wrapper" | "attribute"`; a `plain` form checks that unenhanced forms post
     natively.
5. Built: no-JS Post/Redirect/Get with the signed `__droplet_form_*`
   result (`runtime/form-token.server.ts`, `runAction` in `runtime/app.ts`),
   the docs, the conformance kit's PRG checks, and the shop's product page
   (Handlebars) and login tested with JavaScript off
   (`examples/shop/test/server.test.ts`). How it differs from the plan above:
   - The back target is the `Referer` or `__droplet_return` (below).
   - No usable target answers `400` (plain text) before the action runs,
     not a page of the droplet's own with a link back; a `redirect()` off
     the trusted origins answers `400` too, with or without the secret.
   - The result is read from `event.host` alone (the body's `host`, or what
     `handle` set, e.g. from `Referer`), never from the fragment's query;
     the keys come out of `host` before and after `handle`, and out of the
     browser's universal load `host`.
   - The value is `base64url(JSON { status, data, exp, action })` + `.` +
     `base64url(HMAC)`; the MAC covers a version tag, droplet, build and the
     JSON. Data is copied into null-prototype objects, `__proto__` dropped.
   - A render with a carried result answers `200`, live, with
     `cache-control: private, no-store`; `_data` answers `{ data, form }`
     and the element waits for it before mounting a droplet without inline
     data when the page's URL has its key (added to a server-fetched
     context's `host`, which never has it).
   - Without `DROPLETS_SECRET` (or under 32 bytes) the fragment answers;
     the one-time warning comes with the first native post or
     carried result, not at startup (the env is per request on Workers).
   - Not built: binding the result to a session cookie (parked above).
   - Follow-up, built: `actionUrl()` adds `__droplet_return=<origin +
     pathname>` of the page (`event.host` on the server, the host tokens at
     prerender, `window.location` in the browser), a reserved key kept out
     of `host` and the props. The back target is the `Referer` when it is
     that page (for its query), else `__droplet_return`, else a `Referer`
     on its own; each passes `redirectTarget` and is no page under the
     droplets server's `<location>/droplets/`; `?/name` keys are stripped
     from it. The MAC covers the page's `origin + pathname` (version tag
     `droplets-form-v2`), verified against `event.host`. A `no-referrer`
     page sends `Origin: null` and is refused `403`: documented, with the
     `strict-origin-when-cross-origin` meta tag.

### Not in the first step

- `+droplet.api.ts` with `GET`/`POST`/… handlers per droplet: actions cover
  mutations, `_data` and `/api/*` cover reads.

### Positioning note

"Server islands for any of eight frameworks (Svelte, Vue, React, Preact,
Solid, Hono JSX, Handlebars, Lit), with an HTTP contract." Differences from RSC worth
stating in docs: the product is HTML, cacheable and host-independent, not a
payload that needs a runtime; hydration is opt-in per droplet
(`hydrate = false` ships zero JavaScript); data has a public contract
(`+droplet.server.ts` inline on first render, `/<id>/_data` afterwards).
Closest relatives: OpenComponents, Podium, Astro Server Islands, Cloudflare
Fragments.
