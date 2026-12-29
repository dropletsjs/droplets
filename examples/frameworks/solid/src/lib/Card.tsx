// The card every droplet of this example shows, in its own mode. The
// modules next to it (api.ts, modes.ts) are plain TypeScript.
import { createMemo, createSignal, Errored, Loading, onSettled, Show, type Element } from "solid-js";
import { env } from "$droplets/env/public";
import { bumpCounter, privateFacts, readCounter, serverTime } from "./api.ts";
import { MODES } from "./modes.ts";
import type { Loaded, Mode } from "./types.ts";
// A file the droplet imports: its URL is on the droplets server, wherever the page is.
import logo from "./droplet.png";

export function Card(props: { mode: Mode; data?: Loaded | undefined }) {
  const [hydrated, setHydrated] = createSignal(false);
  // From the server load where there is one, else from /api: a computation may return a promise.
  const facts = createMemo(() => props.data ?? privateFacts());
  // The same, and written by the button.
  const [count, setCount] = createSignal(() => props.data?.count ?? readCounter());

  // Runs in the browser only, after the server markup is adopted (or mounted).
  onSettled(() => {
    setHydrated(true);
  });

  return (
    <article class="card" data-testid="card" data-framework="solid" data-mode={props.mode}>
      <header class="card-head">
        <img class="card-logo" data-testid="logo" src={logo} alt="" width={24} height={24} />
        <span class="card-framework">Solid</span>
        <h2 class="card-title">{MODES[props.mode].title}</h2>
      </header>
      <p class="card-summary">{MODES[props.mode].summary}</p>
      <Show when={props.data}>{(data) => <p class="card-greeting">{data().greeting}</p>}</Show>

      <dl class="card-facts">
        <dt>
          Site<small>public, static</small>
        </dt>
        <dd data-testid="site">{env.PUBLIC_SITE_NAME}</dd>
        <dt>
          Banner<small>public, runtime</small>
        </dt>
        <dd data-testid="banner">{env.PUBLIC_BANNER ?? "not set"}</dd>
        <dt>
          API token<small>private</small>
        </dt>
        <dd data-testid="private">
          <Fetched>{`${facts().apiToken}, channel ${facts().channel}`}</Fetched>
        </dd>
        <dt>Rendered</dt>
        <dd data-testid="rendered">{props.data ? `on the server, ${props.data.renderedAt}` : "in the browser"}</dd>
        <Show when={props.mode === "client"}>
          <dt>
            Server time<small>/api/time</small>
          </dt>
          <dd data-testid="time">
            <Fetched>
              <ServerTime />
            </Fetched>
          </dd>
        </Show>
        <dt>Hydrated</dt>
        <dd data-testid="hydrated">{hydrated() ? "yes" : "no"}</dd>
      </dl>

      <div class="card-counter">
        <span class="card-count" data-testid="count">
          <Fetched>{count()}</Fetched>
        </span>
        <Show when={props.mode !== "ssr-nohydrate"}>
          <button type="button" data-testid="bump" onClick={() => void bumpCounter().then(setCount)}>
            +1
          </button>
        </Show>
        <small>one counter for every droplet: /api/counter</small>
      </div>
    </article>
  );
}

function ServerTime() {
  const time = createMemo(() => serverTime());
  return <>{time()}</>;
}

/** What may still be on its way from /api: "…" until it is here, or when the request fails. */
function Fetched(props: { children: Element }) {
  return (
    <Errored fallback="…">
      <Loading fallback="…">{props.children}</Loading>
    </Errored>
  );
}
