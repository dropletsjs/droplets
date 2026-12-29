---
"@dropletsjs/renderer-solid": minor
"@dropletsjs/droplets": minor
"create-droplets": minor
---

Breaking change: `@dropletsjs/renderer-solid` no longer brings `vite-plugin-solid`. A project with Solid droplets installs it itself when it upgrades: `npm install -D vite-plugin-solid`. `solid()` looks for `solid-js` and `vite-plugin-solid` from Vite's root and, when one is missing, stops with an error that names what to install. With `solid({ plugin: false })` it looks for `solid-js` alone.

`djs add` and `create-droplets` write `vite-plugin-solid` into the projects that use Solid.
