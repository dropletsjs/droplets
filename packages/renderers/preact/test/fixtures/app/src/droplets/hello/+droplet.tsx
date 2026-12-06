import { Suspense, use } from "preact/compat";
import { useState } from "preact/hooks";
import type { DropletProps } from "@dropletsjs/renderer-preact";
import { promised } from "../../lib/promised.ts";

export const ssr = true;
export const hydrate = true;

type Data = { greeting: string; kinds: string; later: Promise<string>; deep: { list: Promise<string>[] } };

function Later({ promise }: { promise: Promise<string> }) {
  return <>{use(promise)}</>;
}

export default function Hello({ data, children }: DropletProps<Data>) {
  const [clicks, setClicks] = useState(0);
  // Always the value: when the element mounts it fresh, the renderer awaits
  // the data first, and a rejection shows the error page instead.
  return (
    <section>
      <h1 data-testid="greeting">{data.greeting}</h1>
      <p data-testid="kinds">{data.kinds}</p>
      <p data-testid="promised">{promised(data.later, data.deep.list[0])}</p>
      <p data-testid="awaited">
        <Suspense fallback="waiting">
          <Later promise={data.later} />
        </Suspense>
      </p>
      <button data-testid="count" onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
      <div data-testid="children">{children}</div>
    </section>
  );
}
