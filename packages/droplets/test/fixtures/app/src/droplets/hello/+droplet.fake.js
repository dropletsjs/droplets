// A `.fake.js` component: the reference renderer in @dropletsjs/droplets/testing.
import { env } from "$droplets/env/public";
// A plain dependency: bundled by default, external when the Vite config says so.
import { kebabCase } from "case-anything";
import { promised } from "../../lib/promised.ts";

export const ssr = true;
export const hydrate = true;

export default ({ data, children }) =>
  `<section class="p-4"><h1 data-testid="greeting">${data.greeting}</h1>` +
  `<p data-testid="kinds">${data.kinds}</p>` +
  `<p data-testid="promised">${promised(data.later, data.deep.list[0])}</p>` +
  `<p data-testid="awaited">waiting</p>` +
  `<p data-testid="site">${env.PUBLIC_FIXTURE_NAME}</p>` +
  `<p data-testid="dep">${kebabCase("Shared Dep")}</p>` +
  `<button data-testid="count">0</button>` +
  `<div data-testid="children">${children()}</div></section>`;

/** Browser behaviour: the button counts its clicks, and `awaited` shows `data.later` once it settles. */
export function attach(target, { data }) {
  data.later.then((later) => {
    const awaited = target.querySelector("[data-testid=awaited]");
    if (awaited) awaited.textContent = later;
  });
  const button = target.querySelector("[data-testid=count]");
  let clicks = 0;
  const onClick = () => {
    clicks += 1;
    button.textContent = String(clicks);
  };
  button?.addEventListener("click", onClick);
  return () => button?.removeEventListener("click", onClick);
}
