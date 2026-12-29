---
"@dropletsjs/renderer-solid": minor
"@dropletsjs/droplets": minor
---

Solid 2. `solid()` uses the Solid the project has installed: `solid-js` 2, with `@solidjs/web` and `@solidjs/vite-plugin` next to it, or Solid 1.9, which stays supported. On Solid 2 the server waits for a component's own async work, and the browser hydrates from the result, with no script of Solid's in the HTML.

On Solid 2 a form takes `ref={enhanceDropletForm(options)}` or `ref={enhanceDropletForm(() => options)}` of `@dropletsjs/renderer-solid/form`; `use:enhanceDropletForm` stays for 1.9.

An error that no `<Errored>` takes in an update stops every Solid 2 droplet on the page: see [Limits](https://dropletsjs.dev/renderers/solid/#limits).

For renderers: `render` may return `records` next to `html`, plain data that `hydrate` gets back as `context.records`.
