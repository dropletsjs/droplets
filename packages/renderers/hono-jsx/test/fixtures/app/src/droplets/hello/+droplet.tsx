import { use, useState } from "hono/jsx";
import type { DropletProps } from "@dropletsjs/renderer-hono-jsx";
import { promised } from "../../hooks.ts";

export const ssr = true;
export const hydrate = true;

type Data = { greeting: string; kinds: string; later: Promise<string>; deep: { list: Promise<string>[] } };

export default function Hello({ data, children }: DropletProps<Data>) {
  const [clicks, setClicks] = useState(0);
  // The value on the server and when hydrating, a promise when mounted from
  // scratch: `use` suspends on it, and a rejection reaches the error boundary.
  const { greeting, kinds, later, deep } = data instanceof Promise ? use(data) : data;
  return (
    <section>
      <h1 data-testid="greeting">{greeting}</h1>
      <p data-testid="kinds">{kinds}</p>
      <p data-testid="promised">{promised(later, deep.list[0])}</p>
      <button data-testid="count" onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
      <div data-testid="children">{children}</div>
    </section>
  );
}
