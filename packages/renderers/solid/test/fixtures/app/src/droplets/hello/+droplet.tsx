import { createMemo, createSignal, Loading } from "solid-js";
import type { DropletProps } from "@dropletsjs/renderer-solid";
import { promised } from "../../lib/promised.ts";

export const ssr = true;
export const hydrate = true;

type Data = { greeting: string; kinds: string; later: Promise<string>; deep: { list: Promise<string>[] } };

export default function Hello(props: DropletProps<Data>) {
  // Rendered as a string: happy-dom drops a `textContent` that is the number 0.
  const [clicks, setClicks] = createSignal(0);
  // The value when hydrating, a promise when mounted from scratch: a memo
  // awaits either, and one that rejected reaches the error boundary.
  const data = createMemo(() => props.data);
  const later = createMemo(() => data().later);
  return (
    <section>
      <h1 data-testid="greeting">{data().greeting}</h1>
      <p data-testid="kinds">{data().kinds}</p>
      <p data-testid="promised">{promised(data().later, data().deep.list[0])}</p>
      <p data-testid="awaited">
        <Loading fallback="waiting">{later()}</Loading>
      </p>
      <button data-testid="count" onClick={() => setClicks(clicks() + 1)}>
        {String(clicks())}
      </button>
      <div data-testid="children">{props.children}</div>
    </section>
  );
}
