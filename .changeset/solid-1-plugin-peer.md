---
"@dropletsjs/renderer-solid": minor
"@dropletsjs/droplets": minor
---

Breaking change: `@dropletsjs/renderer-solid` no longer brings `vite-plugin-solid`. A project on Solid 1.9 installs it itself when it upgrades, `npm install -D "vite-plugin-solid@^2.11.0"`; its droplets need no change. Without it, `vite dev` and `vite build` stop with an error that names the package.
