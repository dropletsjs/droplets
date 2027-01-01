`tests/dev-mixed`: every renderer in one project, under `vite dev` (render, hydrate, HMR without a reload, a broken droplet failing alone), each renderer alone with the packages installed in `node_modules`, and in a production build (no dev code), plus the shape of the sources that keeps dev code behind its gate.

## Rules

- A production build holds no dev or HMR code: no `DEV_MARKERS` text, no `update` export, no dev module, for Node and for Cloudflare's `worker.js`.
  Checked by: `test/production.test.ts`.
- In the packages' sources, a dev module (`runtime/dev-*.ts`, a renderer's `client-dev.ts`) is value-imported only by another dev module, by the build tooling (`packages/droplets/src/vite/`), or for use inside `if (import.meta.env.DEV)`; each `installDev…` is called once per class, there; a dev module runs nothing at its top level.
  Checked by: `test/dev-gate.test.ts`.
- A build with `location` and `host` both fixed holds no host or location token and no `host-tokens` module in its server output or stored renders, for Node and Cloudflare; the builds that compute them per request still do.
  Checked by: `test/production.test.ts` ("a production build with location and host fixed").
- Dev code added to a package adds its marker to `DEV_MARKERS`, and a new dev module's file name to `DEV_MODULE`, in `test/production.test.ts`.
  Checked by: `test/production.test.ts`.
- Each renderer's transforms see that renderer's modules only: React's refresh in React's modules, Preact's Prefresh in Preact's.
  Checked by: `test/dev.test.ts`.
- An edit under `vite dev` never reloads the page: framework HMR, a remount, new data or a notice.
  Checked by: `test/dev.test.ts`.
- A droplet that fails to import under `vite dev` fails alone, and answers again once its file is fixed.
  Checked by: `test/dev-isolation.test.ts`.
- Each renderer starts its droplet on a cold cache and answers a click with the packages installed as real directories in `node_modules`, one project per renderer, whether the browser gets the component or the renderer's client first, and without a reload; so does a Vue droplet that uses a Vue library and a Lit one that uses directives.
  Checked by: `test/dev-installed.test.ts`.
- A dependency Vite finds after `vite dev` started leaves the droplet working once Vite has reloaded the page.
  Checked by: `test/dev-installed.test.ts` ("vite dev finds a React package").
- The tests import the packages' `dist/`: `pnpm build` first, then `pnpm test:integration`.
- A behaviour change comes with a test; a fix with a test that failed before it.

If you need the facts, read them from `README.md` (`## Facts`, one per line: grep for the subject).
