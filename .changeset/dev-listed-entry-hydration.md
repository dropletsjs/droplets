---
"@dropletsjs/droplets": patch
---

Under `vite dev`, a `prerender = true` droplet asked for with the props of one of its `entries` hydrates: its fragment carries the render id and the renderer's hydration records, as in a build. A Solid droplet did not hydrate there before.
