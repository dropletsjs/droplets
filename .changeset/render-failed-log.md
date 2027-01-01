---
"@dropletsjs/droplets": minor
---

The server's log says what failed in a droplet, and in which file. A component that throws while it renders is logged as `droplet-render-failed`, with the component's file (`+droplet.svelte`, say). Before, it was logged as `droplet-load-failed` in `+droplet.server.ts`, even for a droplet without a load. A failure in the load of `+droplet.ts` stays `droplet-load-failed` and now names that file.

If you filter logs or alert on `droplet-load-failed`, add `droplet-render-failed`, or you will miss the components that fail to render. What the browser gets, the statuses, `+error` and `handleError` are unchanged.
