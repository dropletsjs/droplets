# runtime

The code that runs when a droplets server answers and when a droplet comes
alive in the browser. `createDropletsApp()` (`app.ts`) is the Hono app every
adapter serves. `entry-client.ts` is `/index.js`: it defines the custom element
that mounts or hydrates each droplet. Everything here uses web APIs only, so the
same files run on Node, Bun, Deno and Workers.

The app is internal: `../server/app.ts` (production) and `../vite/dev.ts`,
`../vite/prerender.ts` build it from the resolved config and the SSR bundle,
and the adapters serve its `fetch`.

```ts
// ../server/app.ts
const app = createDropletsApp({
  element: config.element,
  health: config.health,
  renderDroplet,
  loadClientModule: (name) => assets.loadClientModule(name),
  loadEntryClient: () => assets.loadEntryClient(),
  buildHash: assets.buildHash,
  trustedOrigins: config.trustedOrigins,
  // …
});
```

Public pieces: `$droplets/server` (`./server`, `server.ts`) and `./enhance`
(`enhance.ts`).

```html
<!-- what a host page does -->
<script type="module" src="https://droplets.example.com/index.js"></script>
<djs-droplet data-droplet="counter" data-droplet-props='{"start":3}'></djs-droplet>
```

## Details

### Files

| File | What it is |
|---|---|
| `app.ts` | `createDropletsApp`: the middleware chain and every route. |
| `host.ts`, `web-url.ts` | The droplet location from request headers, `event.host`, a fixed `host`. |
| `host-tokens.ts` | The host and location tokens of a build and their replacement per request; only a build that computes either per request bundles it. |
| `security.ts` | The origin (CSRF) check, the body size limits, `DROPLETS_TRUSTED_ORIGINS`. |
| `event-fetch.ts` | `event.fetch`: a URL on this server dispatched into the app in-process, any other to the global `fetch`. |
| `dev-log.ts` | The runtime's warnings, for `vite dev` and the build's prerender; a production server has none. |
| `render-timeout.ts` | `render.timeout`: the deadline's signal and its branded reason, the request copy with that signal. Server only. |
| `cookies.ts` | `event.cookies`: parse, serialize, defaults, read-only and prerender jars. |
| `form.ts`, `form-token.server.ts`, `enhance.ts` | Form actions: action URLs, reserved query keys, the signed no-JavaScript result, `enhanceDropletForm`. |
| `payload-wire.ts`, `payload-encode.server.ts`, `payload-decode.ts` | The payload contract: plain JSON plus transported values; the wire names, the server's check and encoder, the browser's decoder. |
| `transport.ts` | `transport` of `src/hooks.ts`: the `Transport` type and the entries both sides keep. |
| `element.ts` | The fragment markup the server writes. |
| `entry-server.ts`, `load.ts`, `props.ts`, `load-headers.ts` | The server bundle's registry, `load`, props validation, `setHeaders`. |
| `server.ts` | `$droplets/server`: `error`, `redirect`, `fail`, `json`, `text`, `sequence`, the event types. |
| `server-records.ts` | Per element and build: where `/index.js` was served from, the public env. |
| `entry-client.ts`, `client-init.ts` | `/index.js`: the custom element and `hooks.client` `init()`. |
| `stale.ts` | `droplets:stale`: its detail and the dispatch, for the element and for an enhanced form. |
| `request-store.ts`, `env-store.ts`, `base64.ts`, `routes.ts` | Per-request info, the runtime env, base64, `/api` route matching. |
| `dev-element.ts`, `dev-notify.ts`, `dev-tool.ts` | Dev only: HMR strategies, toasts, the dev tool hookup. |

### Routes

| Route | Answer |
|---|---|
| `GET /health` | `ok` (path from `health`, `false` turns it off). |
| `GET /` | What `loadIndex` returns: in a build the `index` file (by default `index.html` in the root, or a placeholder page without one), under `vite dev` the devtools page; 404 with `index: false`. |
| `GET /index.js` | The element loader as `loadEntryClient` gives it (the build's `index.js`, the dev loader), `no-store`. |
| `GET /env.js` | The public runtime variables as a script, `public, max-age=600` (`DROPLETS_ENV_MAX_AGE`); 404 without any. |
| `GET /index.css` | An `@import` of the shared stylesheet, `no-store`; `404` without one. |
| `GET /droplets/:id` | The fragment HTML (live, prerendered or the error page). |
| `POST /droplets/:id` | JSON body: render with those props. Form body: run the action. |
| `GET\|POST /droplets/:id/_data` | `{ data, form? }` or `{ error }` as JSON. |
| `GET /droplets/:id/style.css`, `/client.js` | The droplet's CSS and client module, cached a month, immutable; under `vite dev` `client.js` is `no-store`. |
| `/api`, `/api/*` | The project's `+server.ts` routes. |
| import map path | Only with `importMap` set. |

### Request lifecycle

Every request: location → CORS → health → request info → origin check → size limits → finalizer.
Then, except for `/index.js`, `/index.css`, `/env.js` and `/assets/*`: body, `event.host`, cookies, `event`, `handle`.
Then the route.

## Facts

### Location and headers

- The droplet location is resolved once per request in `resolveLocation` and stored on the context before any route runs. `app.ts:955`
- The location header order is `x-droplet-location`, then `Forwarded`, then `X-Forwarded-Host` with `X-Forwarded-Proto`/`X-Forwarded-Port`. `host.ts:80`
- `x-droplet-location` with a comma in it is ignored. `host.ts:83`
- `X-Forwarded-Prefix` supplies the prefix for `Forwarded` and `X-Forwarded-Host` (its first value only). `host.ts:87`
- `X-Forwarded-Port` is used only when it is 1-65535 and `X-Forwarded-Host` has no port. `host.ts:98`
- `Forwarded` is read from its first element only, with quotes stripped. `host.ts:111`
- A location prefix is accepted only if it starts with `/`, is at most 256 characters and has no `//`, `\`, `..`, `?`, `#` or control characters. `web-url.ts:48`
- `webUrl` accepts only `http:`/`https:` URLs and strips credentials and the hash. `web-url.ts:11`
- A header location is trusted only when its origin is the request's own or a `trustedOrigins` entry; `"*"` in `trustedOrigins` trusts any. `app.ts:568`, `app.ts:565`
- An untrusted location header is ignored; under `vite dev` it warns once per source, the value cut to 200 characters in the `location-untrusted` message. `app.ts:554`, `dev-log.ts:62`, `../errors/runtime.ts:395`
- Without a trusted header the location is the request's own origin. `app.ts:571`
- With `location`, every request's location is it and no location header is read. `app.ts:956`
- With `location`, the request info's origin is `location` at build too. `app.ts:973`
- `DROPLETS_TRUSTED_ORIGINS` adds to `trustedOrigins`, read per request. `app.ts:868`
- `"*"` in `trustedOrigins` or `DROPLETS_TRUSTED_ORIGINS` is never refused; under `vite dev` it warns `any-location-trusted` (`<option>: "*" trusts any forwarded location`). `app.ts:968`, `security.ts:73`, `dev-log.ts:64`
- A malformed `DROPLETS_TRUSTED_ORIGINS` entry is skipped; under `vite dev` it warns once per raw value. `security.ts:70`, `dev-log.ts:67`
- `Vary` on fragments and `_data` lists `x-droplet-location`, `forwarded`, `x-forwarded-host`, `x-forwarded-proto`, `x-forwarded-port`, `x-forwarded-prefix` and `origin`; with `location`, `origin` alone; then `accept-encoding` (not on a redirect or a form action's JSON); each name once, case ignored, after what `cors()` appended (`perRequest` is the outermost middleware of both routes). `app.ts:519`, `app.ts:499`, `app.ts:978`
- CORS exposes `Link` and `x-droplets-build`. `app.ts:352`
- `x-droplets-build` carries the build hash on every fragment and `_data` answer, 404 and 405 included (`perRequest`), so the element learns of a stale build before it reads the status. `app.ts:1037`
- `x-droplets-prerender-error: host` or `cookies` marks a 500 when a prerendered droplet reads the host, props, URL or cookies. `app.ts:812`
- `event.url` is the request's path and query under the location, prefix included (`https://shop.example/mfe/droplets/x?who=Ana`); the cookie jar's defaults (`secure`) are judged by the same URL (`publicUrl`). `app.ts:616`
- `event.host` is the `Origin` header (skipping `null`), else the location's origin. `host.ts:142`
- With `host`, `event.host` is its origin plus the reported page's path and query when that page is on it, else the origin alone; `Origin` is not read. `app.ts:1209`, `host.ts:158`
- A reported path is set on the fixed host's URL, never joined, so `//evil.example` stays a path. `host.ts:162`
- `host` joins `trustedOrigins` for the origin check and the action redirect allow-list, not for location trust. `app.ts:713`

### Middleware and `handle`

- `handle`, the body read, `event.host`, cookies and `event` are skipped for `/index.js`, `/index.css`, `/env.js` and `/assets/*`. `app.ts:403`, `app.ts:1048`
- The health route answers `ok` before `handle` runs; its path defaults to `/health`. `app.ts:965`
- The request body is read only for a droplet that exists. `app.ts:1053`
- A `handle` that throws answers through `handleError`, as text, or as JSON under `_data` and `/api`; its `redirect()` passes the redirect bound against `event.host`. `app.ts:1247`
- A `handle` that returns something other than a `Response` answers `handle must return a Response`. `app.ts:1091`
- A failing `hooks.server` import answers through `handleError`, as text. `app.ts:1062`

### Origin check and limits

- The origin check runs unless `csrf.checkOrigin` is `false`. `app.ts:984`
- The origin check refuses a cross-site POST, PUT, PATCH or DELETE with a form-capable type with 403 `Cross-site <METHOD> form submissions are forbidden`. `security.ts:128`
- The origin check lets an untyped request without `Origin` through. `security.ts:126`
- The origin check lets every request through when `trustedOrigins` has `"*"`. `security.ts:124`
- The origin check guards `/api`, `/api/`, `/droplets/` and the import map paths. `security.ts:85`
- Body limits default to 1 MB JSON, 1 MB form, 10 MB multipart and 8 KB `x-droplet-props`. `../core/config.ts:274`
- A body over its type's limit answers 413 `Payload Too Large`. `security.ts:156`
- An `x-droplet-props` header over its limit answers 431 `x-droplet-props is too large; send the props in a POST body`. `security.ts:162`
- A limit of `Infinity` turns that check off. `security.ts:165`
- `limitFor` maps `application/json` and `+json` to the JSON limit, form-urlencoded and `text/plain` to the form limit, anything else to multipart. `security.ts:142`

### `event.fetch` (`event-fetch.ts`)

- Every server event has `fetch`: `RequestEvent` (`handle`, `+server`, `handleError`'s event), `LoadEvent`, `ActionEvent` and `TransformEvent`; `entries` and `DropletLoadEvent` have none. `server.ts:148`, `app.ts:780`, `app.ts:941`, `app.ts:1901`
- `event.fetch` is made once per request in the first middleware, with the request as received, its resolved location and a dispatch into the same app with the request's `env` and execution context. `app.ts:1069`
- A URL is internal when it is relative (resolved against `request.url`), on the request's own origin (path as written) or under the location, prefix included (prefix taken off; the location's origin outside its prefix is not internal); `internalPath` decides. `event-fetch.ts:46`
- Any other URL goes to the global `fetch` with `input` and `init` as given and nothing of the incoming request. `event-fetch.ts:100`
- An internal request is dispatched through `app.fetch`: every middleware, the origin check, the body limits, `handle` (with fresh `locals`) and the route run for it as for a request from outside; a path no route matches answers 404 in-process. `event-fetch.ts:106`
- An internal request carries, each unless `init` sets it, the incoming `cookie` and `authorization` (not with `credentials: "omit"`) and `x-droplet-location`, `forwarded`, `x-forwarded-host`, `x-forwarded-proto`, `x-forwarded-port`, `x-forwarded-prefix` and `origin` (`CONTEXT_HEADERS`, the headers fragments vary on). `event-fetch.ts:18`, `event-fetch.ts:29`, `event-fetch.ts:75`
- A `Request` input's method, headers and body (read as bytes) make the internal request; `init` overrides each. `event-fetch.ts:72`
- A `Set-Cookie` an internal answer carries stays on that response; the outer response gets none of it. `app.ts:1166`
- The depth of internal requests is kept per `Request` in a `WeakMap`; the request that would be the fifth throws `event-fetch-too-deep` (`event.fetch("<url>") would be 5 internal requests deep (the limit is 4): a request is fetching itself`), cut to 200 characters of URL, answered as any other thrown error (500 through `handleError`). `event-fetch.ts:35`, `event-fetch.ts:101`
- While prerendering an internal request works the same, with no cookie to carry; an endpoint that reads cookies answers the build's 500 on that inner response without stopping the build. `event-fetch.test.ts`
- A location header on an internal request is trusted only against `trustedOrigins`, as on any request; `__proto__` as a header name is a header and nothing else (`Headers`, never an object). `event-fetch.test.ts`

### Props

- Fragment props come from the query minus the reserved keys, else from the base64 `x-droplet-props` header. `app.ts:476`
- A malformed `x-droplet-props` (bad base64 or JSON, not an object, not plain JSON, nested past 64 levels) is ignored; under `vite dev` it warns `props-header-malformed` (`ignoring malformed x-droplet-props header`). `app.ts:472`, `app.ts:477`, `dev-log.ts:80`
- Props from a JSON body or `x-droplet-props`, and `form` from a JSON body, reach user code through `plainJson` (`plain-json.ts`): a copy with ordinary prototypes and no own `__proto__` key, refused past 64 levels or for anything `JSON.parse` could not produce. `plain-json.ts:13`, `app.ts:406`, `app.ts:490`
- POST props for a render come from the JSON body (`props`, `context`); an action POST takes them from the query. `app.ts:939`
- The JSON body is read only for POST whose parsed media type `isJsonType` takes (`application/json` or `+json`, the reading `limitFor` uses; `text/xml; a=application/json` is not one); malformed JSON gives no props. `app.ts:398`, `security.ts:135`
- Reserved query keys are `__cb`, `c`, `t`, `noSSR`, `clientOnly`, `__droplet_return`, every key starting with `/` and every key starting with `__droplet_form_`. `form.ts:28`
- `clientOnly` and `noSSR` in the query count by presence. `app.ts:815`
- Props validation errors (`PropsError`) answer 400 with `Invalid props: …`. `entry-server.ts:187`
- `propsKey` sorts keys, so props differing only in key order share a prerender entry. `props.ts:92`

### Fragments: `GET|POST /droplets/:id`

- An unknown droplet answers 404 before any method check, on the fragment and `_data` alike: `Not Found` as text, `{ "message": "Not Found" }` on `_data` (`notFound`). `app.ts:413`, `app.ts:911`, `app.ts:1546`
- A method other than GET and POST (HEAD is Hono's GET without a body, OPTIONS is `cors()`'s) on a known droplet answers 405 with `allow: GET, POST`, text on the fragment and `{ "message": "Method Not Allowed" }` on `_data`, before any body is read (`renderMethods`). `app.ts:422`, `app.ts:1544`
- A path no route matches answers 404 through one `app.notFound`: `{ "message": "Not Found" }` under `_data` and `/api` (`wantsJson`), text elsewhere; a trailing slash (`/droplets/x/`) is such a path, and its body is never read (`RENDER_ROUTE`). `app.ts:979`, `app.ts:423`, `security.ts:92`
- A droplet name in the URL is decoded; a malformed escape names no droplet. `app.ts:909`
- The droplet registry is a `Map`, so `__proto__` names no droplet. `entry-server.ts:93`
- `getEntries` takes events with `props`, `host` and `file` only; `file` is lowercase kebab-case (`isKebabName` of `web-url.ts`) and unique among the droplet's entries, `undefined` counting as absent; every error it throws names the droplet (`droplet: <id>`). It runs at build and, through `prerenderKeys`, on every `vite dev` request to a `prerender` droplet. `entry-server.ts:197`, `entry-server.ts:234`, `entry-server.ts:218`, `web-url.ts:59`, `../../test/runtime/entry-server.test.ts:140`
- A registry entry's `component` and `error` are thunks, like `load` and `serverLoad`: `renderDroplet` and `renderError` await them before anything else, so a component that fails to import is answered as an error of its own, never through the error page. `entry-server.ts:69`, `entry-server.ts:407`, `entry-server.ts:457`
- A POST with a form body runs an action, `text/plain` answers 415, and a `?/name` key with a non-form body answers 400. `app.ts:1996`
- A prerendered fragment is looked up by host key (origin and path), then, with `host`, by the origin-only key, then by props key. `app.ts:1432`, `app.ts:1285`, `app.ts:1286`
- `prerenderKey` is `<propsKey> <origin><path>`, `<propsKey> <origin>` for a render for `host` of the config, or `<propsKey>` for a host-agnostic one. `props.ts:105`
- A prerendered lookup for a droplet with `ssr = false` and no entry for these props answers 404. `app.ts:1287`
- The fragment's context script is written only when the answer has server markup, rendered live or stored at build whatever `ssr` says; without markup (`ssr = false`, `?noSSR`, `?clientOnly`) the context goes on `data-droplet-context`. `app.ts:1783`
- A fragment of a droplet with `hydrate = false` carries no context, neither the script nor `data-droplet-context`, its error page included; only its markup (and its stylesheet link). `app.ts:1655`
- Under `vite dev`, `withDevContext` in `vite/dev.ts` writes `data-droplet-context` onto a fragment that carries no context (no attribute, and no context script of either `type`), from the host and props its `transform` ran with, for the dev remount; the runtime app knows nothing of it, so a production server bundles none of it. An `ssr = false`, `hydrate = false` fragment has no markup, so no `transform` runs and it stays bare. `../vite/dev.ts:56`
- A data payload is written only when the droplet hydrates and the request is not `clientOnly`, and never more than one: `data-droplet-payload="data"` (the result of `+droplet.ts`'s `load`, or the server data when the droplet has no such `load`) when the server ran `load` and `render.rerunLoad` is false, else `data-droplet-payload="server"` (the server data under `server`; `ssr = false`, `?noSSR`, a stored render under `rerunLoad`, or `rerunLoad` true). A failed render's `{ failed, error }` stays on `data`. `app.ts:1834`, `app.ts:1011`
- `load`'s result passes the payload contract only when it goes into the HTML (`renderDroplet`'s `encodeData`); a violation renders `+error` like a failed load. A stored render keeps both encoded payloads (`data`/`transported` and `loadResult`), `loadResult` only when the build writes `data`. `entry-server.ts:419`, `app.ts:1736`
- `data-droplet-render` is written only when there is server HTML. `element.ts:61`
- A failed render answers 500 with the error component, else the action's status, else 200. `app.ts:1807`
- Past `render.timeout` the fragment answers 504: the payload is `{ failed, error }` with `error` `{ status: 504, message: "Gateway Timeout" }`, the error page renders as for a failed load (none for `ssr = false` or `?noSSR`), and `setHeaders` is not applied. `app.ts:1808`, `app.ts:1885`
- The deadline covers only the live call: `renderDroplet` (server load, `+droplet.ts` load, the component) or, without server markup, the server load; it starts after `handle`, the props schema, a form action, the carried form result and the prerendered lookup, and covers neither `transform` nor the error page. `app.ts:1484`
- With a deadline, the loads' event gets a copy of `event.request` with `AbortSignal.any([request.signal, deadline])`; an unread body goes to the copy as a clone (`request.clone()`), so the original stays readable, an already read one (after a form action) is left out. `handle`, the action and `transform` keep the original. `app.ts:1489`, `render-timeout.ts:45`
- The deadline aborts with a `TimeoutError` `DOMException` that carries `Symbol.for("droplets.render-timeout")`; only that brand ends the race, so a client that went away or an author's own `AbortSignal.timeout` stays the load's own failure (500). The timer is cleared at the answer. `render-timeout.ts:10`, `render-timeout.ts:27`
- A result or a failure that comes after the deadline is dropped, and always has a handler; `entry-server.ts` rethrows whatever a load throws once the request's signal carries the brand, with no `console.error` and no `handleError` of `+droplet.server.ts`. `app.ts:1490`, `entry-server.ts:154`
- `render.timeout` `Infinity` sets no timer and no request copy; `building` has no deadline whatever the option says. `app.ts:1485`
- A timeout warns through `devLog.renderTimeout` every time (`vite dev`); a production server logs nothing for it. `dev-log.ts:95`
- A response carrying a form result gets `cache-control: private, no-store`. `app.ts:1789`
- `fragmentCacheControl` defaults to `private, no-store, no-transform` and is set only on a 2xx answer that has none; an error, a 404, a 405 and a redirect carry no default (`perRequest`). `../core/config.ts:266`, `app.ts:1098`
- `perRequest` adds `no-transform` to the `Cache-Control` of every fragment and `_data` answer but a redirect and a form action's JSON (`isAction`), and gzips them through `gzipAnswer` (`compress.ts`), never at build. `app.ts:1093`, `app.ts:1104`, `app.ts:1852`, `compress.ts:100`
- The 303 of a native post that carries the signed result back to the page is `private, no-store`. `app.ts:1965`
- The `Link` header preloads `style.css` (only with styles), each CSS file and the entry, and modulepreloads `client.js` only when `hydrate === true`. `app.ts:1607`
- `linkHeader: false` drops the `Link` header. `app.ts:1382`
- `client.js` and `style.css` URLs in a fragment carry `?c=<build>`. `app.ts:1365`
- The origin check counts a POST, PUT, PATCH or DELETE as form-capable when it is form-urlencoded, multipart or `text/plain`. `security.ts:33`
- Every URL a fragment emits for its own files is built on the droplet location. `app.ts:1378`

### `_data`

- `_data` answers `{ data }`, plus `form` when a result is carried, plus `transported` when either holds a transported value. `app.ts:1569`, `app.ts:1572`
- `_data` answers a failed load with 500 `{ error }`. `app.ts:1566`
- `_data` answers 504 `{ error }` past `render.timeout`, `error` `{ status: 504, message: "Gateway Timeout" }`. `app.ts:1563`
- `_data` answers PUT, PATCH and DELETE with 405 and `allow: GET, POST`, as the fragment does (`renderMethods`). `app.ts:1546`
- `_data` carrying a form result gets `cache-control: private, no-store`. `app.ts:1571`

### Static routes

- `/index.js` answers 404 without `loadEntryClient` or code, and is `no-store`. `app.ts:1157`, `app.ts:1162`
- `/index.js` answers what `loadEntryClient` returns, with nothing added. `app.ts:1163`
- `/env.js` answers 404 without `publicEnv` or when it has no names (no `public: true` variable without `static`). `app.ts:1172`, `app.ts:1175`
- `/env.js` is `publicEnvScript` of `publicEnv()` under `<element>:<build>`, read through `readRuntimeEnv`, nothing taken from the request. `app.ts:1343`, `entry-server.ts:455`
- `/env.js` cache-control is `public, max-age=600`; `DROPLETS_ENV_MAX_AGE` sets the seconds, `0` gives `no-store`. `app.ts:392`, `app.ts:432`, `app.ts:1177`
- `DROPLETS_ENV_MAX_AGE` is parsed once per raw value (a `Map`); anything but a non-negative integer of seconds keeps 600, with a warning once per value under `vite dev` only. `app.ts:435`, `app.ts:450`, `dev-log.ts:82`
- `/index.css` answers 404 when there is no global CSS or it is empty. `app.ts:1188`
- `style.css` answers 404 when the droplet has no stylesheets, or no `dropletStyles` loader is set; with stylesheets it answers `text/css`, cached a month. `app.ts:1374`, `app.ts:1204`
- `styleImports` is `style.css`: one `@import url("../../<file>")` per stylesheet, relative to `/droplets/<id>/style.css`; `vite build` writes the same as a file. `app.ts:352`, `../vite/build.ts:356`
- A fragment links and preloads `style.css` only when the droplet has stylesheets. `app.ts:1602`
- `client.js` answers 404 for an unknown droplet, `hydrate === false` or no loader. `app.ts:1216`
- Cached files get `public, max-age=2592000, immutable`. `app.ts:1112`
- `clientCacheControl` (internal) replaces that for `client.js`; only `vite dev` sets it. `app.ts:1449`, `../vite/dev.ts:512`
- With `fileHeaders` (`fileHeaderTable(config)`, what `createServerApp` passes), every 2xx or 304 answer to a path the table matches gets that rule's headers, with the other headers the table names removed, set inside `handle`; without it (`vite dev`, the prerender) each route keeps its own. `app.ts:211`, `app.ts:1265`, `file-headers.ts:80`
- With `fileHeaders`, the `cors` middleware is skipped for every path the table matches (a preflight there included): a build file's only `Access-Control-Allow-Origin` is the table's `*`. Without `fileHeaders`, `cors` covers every route. `app.ts:1123`
- The import map answers 404 when none is configured, is `no-store`, and escapes `<`. `app.ts:1135`
- `/` answers `loadIndex()`'s HTML, else 404. `app.ts:1321`

### Form actions

- A request names one action at most; two `?/name` keys answer 400 `One action per request: ?/name once`. `app.ts:1615`
- A droplet without `actions` answers 405 with `allow: GET`. `app.ts:1865`
- An unknown action answers 404 `No action named "<name>"`, the name cut to 100 characters, when the name matches `ACTION_NAME`; any other name answers 404 `No such action` without echoing it. `app.ts:1868`
- Action names match `^[A-Za-z_][\w-]*$`. `form.ts:143`
- An action is found only through `ACTION_NAME`, a deny list (`__proto__`, `constructor`, `prototype`) and `Object.hasOwn`. `entry-server.ts:385`
- An action answers JSON when `accept` prefers it over HTML (`prefersJson`): `application/json` or `application/*` with a weight at least `text/html`'s, never through `*/*` alone. `app.ts:1872`, `accept.ts:48`
- A JSON action answer is the outcome with the failure's status, else 200, plus `transported` when its data holds a transported value. `app.ts:1941`
- An action redirect, native or JSON, goes only to this server or a trusted origin (`redirectTarget`, the same check in both modes and the same as a load's or `handle`'s), else 400 `Bad Request: the action redirects off this site` (as `{ message }` in JSON) and a `console.error` (`offSiteRedirect`). `app.ts:657`, `app.ts:1926`
- A JSON action redirect answers 200 `{ type: "redirect", status, location }` with the checked absolute URL. `app.ts:1935`
- A native action redirect answers 303. `app.ts:1936`
- Action data the payload contract refuses answers 500 with `payload-not-serializable` logged (`console.error`) and the message from `handleError`. `app.ts:1988`
- A native post's result that holds a transported value is minted without its data; under `vite dev` with a `form-result-not-plain` warning. `app.ts:1951`, `dev-log.ts:91`
- With `DROPLETS_SECRET` set, a form posted without JavaScript needs `__droplet_return` or a `Referer` on this server or a trusted origin, else 400. `app.ts:1879`
- With `DROPLETS_SECRET`, a native post answers 303 back to its page with `__droplet_form_<droplet>_<build>` holding the signed result. `app.ts:1966`
- Without `DROPLETS_SECRET`, a native post answers the fragment with the form result inline. `app.ts:1706`
- A form result over 2 KB is sent without its data; under `vite dev` with a warning. `app.ts:1962`, `dev-log.ts:85`
- The back page refuses `<location>/droplets…` URLs. `app.ts:750`
- `__droplet_return` is at most 2048 characters. `app.ts:756`
- A carried form result is used only when its action still exists. `app.ts:926`
- A carried form result that is dropped (malformed, a signature that does not verify, expired, dated ahead, invalid contents, no page, no usable `DROPLETS_SECRET`, an action missing or failing to load) warns `form-result-dropped` with the reason under `vite dev`; production logs nothing; another build's key is never read. `app.ts:1072`, `form-token.server.ts:177`, `dev-log.ts:88`, `../errors/runtime.ts:489`

### The payload contract (`payload-*.ts`)

- What goes to the browser as data (the server load's data, `+droplet.ts`'s `load` result in the `data` payload, an action's result as `form` or as the JSON answer) is plain JSON plus `Date`, `Map`, `Set`, `URL`, `BigInt` and the promises `settle()` settled (a marker in place, the value under `settled`), nested; built-ins match by exact prototype, so a subclass is refused. `payload-encode.server.ts:50`
- The server load's data is encoded on every render, `hydrate = false` included, and in `_data`'s load, inside the render's `try`: a refused value fails the render (`+error`, logged as `droplet-load-failed`). `entry-server.ts:462`, `entry-server.ts:356`
- The encoder refuses, naming the path: a cycle (over ancestors only; a shared reference is copied), a function, a symbol, an object with an own enumerable symbol key (`settle()` keeps such keys on the copies it makes), a class with no transport, a promise `settle()` did not settle (one in a `Map`, a `Set` or a class instance), `undefined` or a hole in an array, a non-finite number, an invalid `Date`, an own `toJSON`, nesting past 64. An `undefined` property and an own `__proto__` key are left out; `-0` becomes `0`. `payload-encode.server.ts:102`
- An envelope lists transported values as `transported: [[path, name], …]`, paths from the envelope root, inner values first, absent when empty; a promise is `{ "$$DROPLET_JS_PROMISE$$": "<id>" }` in its place (`[path, "Promise"]` in the table), the id the one `settle()` gave it, and its value goes under `settled: { "<id>": value }` with `render` (the render id the ids carry), both absent without promises, a promise met twice under one id, its own transported values (nested promises included) listed at `["settled", "<id>", …]` and decoded by the same table, `undefined` as `null` listed `undefined`; one envelope carries one render's promises, a value once when several parts hold its promise (`wireEnvelope` throws `payload-promises-mixed` for a second render's); the decoder applies the whole table first, then resolves each value through `settlePromise`, the function `/stream` will call, and refuses a marker that is not exactly that one key, an id that is not the record key, `:` and a canonical number, a marker without its value and a value without its marker; an author's own object with that key stays plain data where no `Promise` entry lists it. `payload-encode.server.ts`, `payload-decode.ts`
- A renderer's `records` (`{ html, records }` out of `render`) are encoded as `hydration records` under the payload contract and go in the droplet's payload, a failed render's and a stored one's included, only when the component hydrates; the browser hands them to `hydrate` as `context.records`, never to a mount. `entry-server.ts:161`, `app.ts:79`, `entry-client.ts:132`
- `settle()` (`load.ts`) settles every promise in plain objects and arrays at any depth, in parallel, each raced against the server's `render.timeout` lever, and keeps it in the data as a promise marked `status: "fulfilled"`, `value` and a `Symbol.for("droplets.settled-promise")` brand; a rejection anywhere rejects the whole. On the server each promise it meets gets the id `<element-name>:<build-hash>:<droplet-id>:<render-id>:<n>` (a `Symbol.for("droplets.promise-id")` field), `n` counted from 0 across the render's two loads (one `createStamp` per render), the same promise met again keeping its id; `app.ts` passes the element and build as `ids` to `renderDroplet` and `loadDropletData`, and the SSR bundle creates the render id before the loads (a fresh one for `loadDropletData`, a payload of its own). `load.ts`, `payload-wire.ts`, `entry-server.ts`
- The browser's `Promise` decoder is bound to a record of `globalThis.__DROPLETS_JS__` (`promise-registry.ts`), keyed `<element-name>:<build-hash>:<droplet-id>:<render-id>` (the tag name, `data-droplet-build` or the loaded build and `data-droplet` of the element reading the payload, and the envelope's `render`, which must equal `data-droplet-render` for a fragment with markup; a fresh render id for a payload without promises; `payloadRecordKey`), its entries by full promise id, every id checked to be that key, `:` and a number, get-or-create, the first settlement winning; each element holds the record of its latest read and releases it on the next read and at teardown, and the last release drops it; `/index.js` creates the registry, adopting an array a host left at the name as its `queue` (items kept, unread) and exposing `push`, and replaces anything else there (a warning under `vite dev`, `registry-name-taken`). `entry-client.ts`, `payload-decode.ts`
- A render id is 12 random bytes from `crypto.getRandomValues`, base64url (16 characters), on the server and for a browser read. `render-id.ts`
- Only the browser decodes: `payload-decode.ts` is imported by `entry-client.ts` alone, and the server never reads anything a request carries as transported. `payload-decode.ts:101`
- The decoder walks own keys of plain objects and in-range indices of arrays, refuses `__proto__`, `constructor` and `prototype`, starts at `data`, `server`, `form` or `records`, finds names in a `Map` and assigns with `defineProperty`; any failure makes the whole payload unreadable. `payload-decode.ts:69`, `payload-decode.ts:15`, `payload-wire.ts:29`
- `transport` of `src/hooks.ts`: both sides keep the same entries (`readTransport`); an entry named like a built-in, one that is not a plain object with own `encode` and `decode` functions, or all of a `transport` that is not a plain object is ignored. `transport.ts:62`, `transport.ts:69`, `transport.ts:64`
- The SSR bundle's encoder tries the kept entries' `encode` before the built-ins, every render and `_data` alike, and warns about each ignored entry under `vite dev` only (`transport-ignored`). `entry-server.ts:82`, `entry-server.ts:89`
- The element decodes with one `Map` built at module level: the kept entries' `decode`, then the built-ins, which win a shared name; an enhanced form decodes through the element, so both read the table of `/index.js`. `entry-client.ts:177`

### Form tokens (`form-token.server.ts`)

- The form token is verified with HMAC-SHA-256 before its payload is parsed. `form-token.server.ts:189`
- A form token is at most 2048 characters. `form-token.server.ts:27`
- A form token lives 5 minutes, with 60 seconds of clock skew. `form-token.server.ts:23`
- `DROPLETS_SECRET` should be at least 32 bytes; a missing or shorter one is ignored, with a warning once under `vite dev`. `form-token.server.ts:29`, `form-token.server.ts:96`, `dev-log.ts:70`
- The token's MAC covers the version `droplets-form-v2`, the droplet, the build and the page. `form-token.server.ts:128`
- A form token's status must be 200 or 400-599. `form-token.server.ts:213`
- A form token's data is copied into null-prototype objects (`plainJson` with `nullPrototype`). `form-token.server.ts:219`

### Cookies

- Cookies default to `httpOnly`, `sameSite: "lax"` and `secure`, except over plain HTTP to a loopback host. `cookies.ts:132`
- Setting, deleting or serializing a cookie needs an absolute `path`. `cookies.ts:96`
- `sameSite: "none"` needs `secure: true`. `cookies.ts:84`
- Cookie parsing keeps the first value of a name. `cookies.ts:39`
- Cookies are read-only in `load`; `set`, `delete` and `serialize` throw. `cookies.ts:188`
- `setHeaders` refuses `set-cookie`. `load-headers.ts:43`

### `$droplets/server` (`server.ts`)

- `error(status)` takes 400-599. `server.ts:395`
- `redirect(status, location)` takes 300-308 and an http(s) or on-site target. `server.ts:407`
- `fail(status)` takes 400-599. `server.ts:457`
- `json()` sets `content-type: application/json`. `server.ts:543`
- `text()` sets `text/plain; charset=utf-8`. `server.ts:548`
- A thrown `HttpError` answers its status and message; a thrown `Redirect` answers its target absolute, resolved against `event.host` for a load, `transform` or `handle` and against `event.url` for a `+server` route, only when its origin is the request's own, the location's, a trusted origin or `host` (`redirectTarget` over `redirectOrigins`, `"*"` never counts), else 400 `Bad Request: the droplet redirects off this site` (`handle`, `the endpoint` for those) as text or `{ message }` by the route, logged once with `console.error`. `app.ts:661`, `app.ts:672`, `app.ts:726`
- Any other thrown error is logged and answers 500 with `handleError`'s message, never a stack. `app.ts:876`
- What no handler caught goes to Hono's `onError`, which answers through `failure` and `handleError` too: JSON for `_data` and `/api/*`, text elsewhere, logged as `request failed: <path>`. `app.ts:978`
- The log line of a failure names where it failed, then the path once: `droplet failed: /droplets/x`, `endpoint failed: /api/x`, `action <name> failed: …`. `app.ts:862`, `app.ts:1914`
- The fragment's context is serialized inside the render's `try`, so a value `JSON.stringify` refuses answers through `handleError`. `app.ts:1552`
- Without `handleError`, production renders answer `Internal Error`. `load.ts:49`

### `/api`

- `/api` without a matching route answers 404 `{ "message": "Not Found" }`, through the same `notFound`. `app.ts:1821`
- `/api` accepts GET, POST, PUT, PATCH, DELETE, OPTIONS and HEAD. `routes.ts:6`
- `/api` HEAD falls back to GET with a null body. `app.ts:2015`
- `/api` picks the handler of an HTTP method's name through `Object.hasOwn`; `fallback` takes every method the module does not export, a non-standard one (`FOO`) included; an export of any other name (`CONFIG`) is never called. `app.ts:1838`
- `/api` answers an unhandled method with 405 `{ "message": "Method Not Allowed" }` and `allow` listing the exported methods, omitted when there is none. `app.ts:2020`
- `/api` answers a handler that returns no `Response` with 500 JSON. `app.ts:1794`
- `allowedMethods` adds HEAD when GET is there. `routes.ts:93`

### Prerender host tokens

- Prerender host tokens are `__$DROPLET_HOST_<nonce>$__`, `__$DROPLET_PATH_<nonce>$__` and `http://droplets.invalid/__$DROPLET_LOCATION_<nonce>$__` (no `_<nonce>` without a nonce). `host-tokens.ts:29`
- `tokenNonce` is 16 random hex characters. `host-tokens.ts:43`
- At build, an entry without `host` under `host` of the config renders for a real URL of that origin, `pathname` and `href` the path token; it is stored under the origin-only key. `app.ts:1023`, `host.ts:175`, `app.ts:1442`
- Host tokens are replaced HTML-escaped in markup and JSON-escaped in data. `host-tokens.ts:137`
- `tokenNonce` also replaces tokens in live renders. `app.ts:975`, `app.ts:1310`
- `app.ts` imports `host-tokens.ts` for its types only: the replacers come in as the internal `tokens` option, from the SSR bundle (`virtual:droplets-config`), the prerender or `vite dev`. `app.ts:14`, `app.ts:880`, `../server/app.ts:127`, `entry-server.ts:482`
- Without `tokens`, a stored render is served as stored, a live one as rendered, and a build stores renders without a nonce. `app.ts:1289`, `app.ts:1309`, `app.ts:1439`

### Fragment markup (`element.ts`)

- The fragment element is `<djs-droplet>` unless `element` says otherwise. `app.ts:981`
- The fragment element carries `data-droplet`, and optionally `data-droplet-build`, `data-droplet-render`, `data-droplet-context` and `data-droplet-error`. `element.ts:66`
- Inline payloads are `<script>` with `data-droplet-payload="context"`, `data-droplet-payload="data"` or `data-droplet-payload="server"`, `type="application/json"` under `fragmentDataEncoding: "plain"` (the default) and `type="application/text"` under `"base64"`. `element.ts:50`, `element.ts:56`
- Under `"plain"` a payload is `JSON.stringify` of the value with every `<`, `>`, `&`, U+2028 and U+2029 replaced by its `\uXXXX` escape, so its text holds none of them and parses as JSON unchanged. `app.ts:508`, `app.ts:516`
- Under `"base64"` a payload is base64 of the UTF-8 JSON with `<` as `\u003c`, byte for byte the form before `fragmentDataEncoding`. `app.ts:515`
- `data-droplet-context` is base64 of the JSON whatever `fragmentDataEncoding` says. `app.ts:1908`
- `fragmentDataEncoding` is read once per app (`"plain"` when absent) and applies to the context, `data` and `server` payloads alike; the prerender worker passes the build's value to the app that writes the prerender files. `app.ts:1005`, `../vite/prerender-worker.ts:123`
- The droplet's stylesheet link carries `data-droplet-style`. `element.ts:72`
- Server HTML sits in `<div style="display: contents" data-droplet-entry>`. `element.ts:73`
- Inline JSON escapes `<` as `<`. `app.ts:456`

### Server records and env

- `serverKey` is `<element>:<build>`, shared by `/index.js`, `$droplets/drop` and `$droplets/form`. `server-records.ts:29`
- `serverLocation` is the record's origin, else the build root `__DROPLETS_BUILD_ROOT__` from `import.meta.url`. `server-records.ts:69`
- `serverCredentials` is the record's `credentials` (`"include"`), else `"same-origin"`, the browser's default. `server-records.ts:44`
- The element's module writes `credentials: "include"` into its server's record when the client build's `corsCredentials` is true, before any element runs. `entry-client.ts:38`
- The runtime env falls back to `process.env` where `process` exists. `env-store.ts:26`
- Request info uses `AsyncLocalStorage` through `process.getBuiltinModule`, never a Node import. `request-store.ts:46`
- A production server logs errors only, with `console.error`: the registry entry formatted in the configured `errorFormat` (`formatMessage`), then the error as it is. `app.ts:710`, `app.ts:814`, `app.ts:822`, `app.ts:861`, `app.ts:1914`, `entry-server.ts:328`
- A droplet that fails on the server logs one line of its own: `droplet-load-failed` with `+droplet.server.ts` for the server load, `droplet-load-failed` with the file's name (`+droplet.ts` or `.js`) for the other load, `droplet-render-failed` with the component's file name for the render. A value the payload contract refuses counts as the load that returned it, refused hydration records as the render. The prerender logs the same. `entry-server.ts:328`, `entry-server.ts:456`, `../../test/integration/failure-log.test.ts`
- Without `+error.*` the request's `request-failed` line follows that one, with the same error, and when `handleError` throws, with what it threw; an error page that throws while it renders logs `request-failed` alone, after the line of what it was to show. `app.ts:890`, `../../test/integration/failure-log.test.ts`
- Runtime warnings reach the logger only through `devLog` (`vite dev`, the build's prerender) or behind `import.meta.env.DEV` (`entry-server.ts`), so a production bundle holds neither. `app.ts:228`, `entry-server.ts:169`, `entry-server.ts:433`
- `DEV_DROPLETS_LOG` sets the level of the dev and build log; a production server ignores it. `../core/logger.ts:44`

### The element (`entry-client.ts`)

- The element reads an inline payload by its `type`, whatever the server's `fragmentDataEncoding`: `application/json` with `JSON.parse` (no reviver), `application/text` as base64 JSON; any other `type` is logged as `inline-payload-unreadable`, as a payload that does not parse. `entry-client.ts:535`
- The element reads props from the inline context script, then `data-droplet-context`, then `data-droplet-props` (plain JSON); a payload that does not parse is logged and the next one is read. `entry-client.ts:575`
- The element hydrates from the `data` payload without running `load`; else it decodes the `server` payload and runs `load` on it; else it asks `_data` and runs `load`. A refresh and a client-only mount always run `load`. `entry-client.ts:544`, `entry-client.ts:1023`
- An inline data payload whose `transported` table cannot be applied is logged (`payload-undecodable`) and taken as absent, so the next one (`server`, then `_data`) is read; an undecodable `_data` answer renders nothing. `entry-client.ts:544`, `entry-client.ts:912`
- `updateForm` on a droplet that is not hydrated sends `form` with its fragment request only when it is plain JSON; under `vite dev` it warns `form-result-not-plain` otherwise. `entry-client.ts:1454`, `dev-element.ts:366`
- `updateForm({ form, action })` on a droplet that is not hydrated asks for its fragment again with the props and page of `action`, the URL of the action that answered, as a form posted without JavaScript has them: the query's keys minus the reserved ones and `__proto__`, the first of a repeated key, as strings, in a null-prototype object; the page from `__droplet_return`, the browser's own URL (query kept) when it is that page. `entry-client.ts:1549`
- An `action` that is not this droplet's own (`ownAction`: another origin or path, credentials, no URL) gives no props; the element's own context is used, as without an `action`. `entry-client.ts:1557`
- `enhanceDropletForm` hands `updateForm` the action URL it posted to. `enhance.ts:421`
- The element's server location is `serverLocation` for its element and build. `entry-client.ts:471`
- `_data` is fetched with POST to `<location>/droplets/<id>/_data?__cb=<now>`, a JSON body and `redirect: "manual"`. `entry-client.ts:895`
- The element shows the error page for `{ error }` from `_data` on a 500 or a 504 (`render.timeout`); any other answer without `data` renders nothing (`NothingToRender`). `entry-client.ts:917`
- `_data` and a fragment rendered again after a post are fetched with `serverCredentials` for the element's server. `entry-client.ts:900`, `entry-client.ts:1516`
- `data-droplet-hydrate` takes `""`, `true`, `false`, `visible` and `interactive`, case-sensitive. `entry-client.ts:1291`
- `data-droplet-hydrate="false"` never stops a script droplet. `entry-client.ts:1294`
- `interactive` without server markup hydrates at once. `entry-client.ts:1302`
- `visible` uses a 200px root margin, 1000px without markup. `entry-client.ts:240`
- `interactive` waits for `pointerdown`, `focusin`, `keydown` or `click`. `entry-client.ts:243`
- Clicks before hydrate are captured, and dropped instead of replayed after 1500 ms of waiting or once 10 s old. `entry-client.ts:845`
- A held click records its node's child-index path from the content root; when hydration replaced the node, it replays on the element at that path if it has the same tag, else it is dropped. `entry-client.ts:284`, `entry-client.ts:822`
- A second click within 400 ms of the first counts as a retry, not a new click. `entry-client.ts:774`
- A build mismatch keeps the server HTML and dispatches `droplets:stale` (bubbles, composed) through `reportStale` of `stale.ts`, the same dispatch an enhanced form uses. `entry-client.ts:877`, `stale.ts:33`
- An answer to `_data` or to a fragment request from another build (`x-droplets-build`) is reported as stale before its status or body is read, so a 404 from a newer build is never taken for a missing droplet; the fragment stays as it is. `entry-client.ts:902`, `entry-client.ts:1518`
- An unknown droplet keeps its markup and does nothing. `entry-client.ts:1353`
- Host children go into `[data-droplet-slot]` or replace `[data-droplet-children]`, moved with `moveBefore` when available. `entry-client.ts:231`
- With several markers, the container lives in the first connected one in document order, at connect among the server's and after `fill` among the reported ones, whichever was reported first; `empty` moves it to the next, else parks it. `entry-client.ts:657`
- `data-droplet-enhance` on a form opts it into `enhanceDropletForm`. `entry-client.ts:1466`
- Re-rendering a fragment needs a `text/html` answer. `entry-client.ts:1523`
- `connectedMoveCallback` keeps the instance when the element is moved. `entry-client.ts:874`
- `disconnectedCallback` tears down in a microtask, so a re-insert keeps the instance. `entry-client.ts:1600`
- Dev code reaches the element only through `if (import.meta.env.DEV) installDevElement(...)`. `entry-client.ts:1619`

### `enhanceDropletForm` (`enhance.ts`)

- `enhanceDropletForm` intercepts only POST forms, form-urlencoded or multipart, with target `""` or `_self`. `enhance.ts:173`
- `enhanceDropletForm` intercepts only forms posting to exactly `<location>/droplets/<id>`. `enhance.ts:185`
- `enhanceDropletForm` posts with `accept: application/json` and `redirect: "manual"`. `enhance.ts:366`
- `enhanceDropletForm` posts with `serverCredentials` for its element's server (`<element>:<build>`). `enhance.ts:371`
- `enhanceDropletForm` dispatches `droplets:action` on `globalThis`. `enhance.ts:418`
- `enhanceDropletForm` reads the answer through `Object.hasOwn`. `enhance.ts:238`
- `enhanceDropletForm` decodes an answer's `transported` table through the element's `decodePayload`; `droplets:action` keeps the wire tree, `updateForm` and `onResult` get the decoded data, and an undecodable answer is logged (`payload-undecodable`) and applies nothing. `enhance.ts:399`, `enhance.ts:406`
- `enhanceDropletForm` reads `x-droplets-build` before the answer's body, as the element does; an answer from another build dispatches `droplets:stale` on the droplet's element (`reportStale`, `stale.ts`) and applies nothing: no `updateForm`, no `onResult`, no `droplets:action`. `enhance.ts:373`
- `actionTarget()` gives the loader's build with the droplet and the location, so an enhanced form can tell an answer from another build. `entry-client.ts:1397`
- `enhanceDropletForm` follows only an absolute http(s) redirect location without credentials, as the server answers one; a relative, protocol-relative (`//…`, `/\…`) or `javascript:` one is logged and not followed. `enhance.ts:260`, `enhance.ts:422`

### `hooks.client`

- `init()` that is not a function logs an error; a rejection or throw is logged, never awaited. `client-init.ts:46`

### Dev

- Dev strategies come from `?strategy=`, then `sessionStorage` `droplets:strategy:<origin>`, then the config. `dev-element.ts:263`
- Dev follows `droplets:update`, `vite:beforeUpdate`, `droplets:hooks-client`, `droplets:hooks` (an edit to `src/hooks.ts`: a notice under `hmr`, a console line under `manual`, a reload otherwise) and `droplets:hot-fallback`. `dev-element.ts:738`
- Dev toasts show at most 3, and a toast without a reload button closes after 10 s. `dev-notify.ts:94`
- The dev tool is injected per `?injectTool=` (anything but `false` injects), else per the config. `dev-element.ts:832`
- A second `/index.js` of one server from another build warns once in dev, naming the element and both builds (`serverBuilds`); in production it adopts the elements silently and the first build's code runs them. `dev-element.ts:204`, `entry-client.ts:1643`
- The dev remount tells a server fragment by its context, or by `data-droplet-build` with server markup; anything else mounts in the browser. `dev-element.ts:343`
- A dev toast carries `data-droplet-key`; a notification with the same key replaces the one shown. `dev-notify.ts:48`
