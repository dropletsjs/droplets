---
"@dropletsjs/droplets": patch
---

Under `vite dev`, a droplet went blank with "Invalid hook call" when Vite found a dependency after it started (a React package on the first visit, or an import added while the server runs), until `vite dev` was restarted. The browser kept the droplet's old `client.js` from its cache. `vite dev` now sends `client.js` with `Cache-Control: no-store`, so the page works after Vite's own reload. Production is not affected.
