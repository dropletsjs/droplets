---
"@dropletsjs/renderer-solid": minor
"@dropletsjs/droplets": minor
---

Solid 2. `solid()` works with the Solid the project has: `solid-js` 2 with `@solidjs/web` and `@solidjs/vite-plugin`, or 1.9 with `vite-plugin-solid` as before. On Solid 2 the server awaits a component's own async work, and the browser hydrates from what it settled to, with no script of Solid's in the HTML.

A form takes `ref={enhanceDropletForm(options)}` or `ref={enhanceDropletForm(() => options)}` of `@dropletsjs/renderer-solid/form` on Solid 2; `use:enhanceDropletForm` stays for 1.9.

For renderers: `render` may return `records` next to `html`, plain data that `hydrate` gets back as `context.records`.
