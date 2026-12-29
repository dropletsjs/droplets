/** The components of the unit tests, compiled as a droplet's: for the server, and hydratable for the browser. */
import { createMemo, createSignal, Errored, Loading, Show, untrack } from "solid-js";
import { isServer } from "@solidjs/web";
import type { DropletErrorProps, DropletProps } from "../../src/index.ts";

/** `data` settled, as a droplet hydrates with it. */
type Props<Data> = Omit<DropletProps<Data>, "data"> & { data: Data };

type Data = { greeting: string };

export function Hello(props: Props<Data>) {
  const [clicks, setClicks] = createSignal(0);
  return (
    <section>
      <h1 data-testid="greeting">{props.data.greeting}</h1>
      <button data-testid="count" onClick={() => setClicks(clicks() + 1)}>
        {String(clicks())}
      </button>
      <div data-testid="children">{props.children}</div>
    </section>
  );
}

/** Several roots, as an error page may have. */
export function Oops(props: DropletErrorProps<{ message: string }>) {
  return (
    <>
      <p data-testid="oops">{props.error.message}</p>
      <div>{props.children}</div>
    </>
  );
}

/** The children marker leaves and comes back. */
export function Toggling(props: Props<unknown>) {
  const [isShown, setShown] = createSignal(true);
  return (
    <section>
      <button data-testid="toggle" onClick={() => setShown(!isShown())}>
        toggle
      </button>
      <Show when={isShown()}>
        <div>{props.children}</div>
      </Show>
    </section>
  );
}

type LaterData = { name: string; compute: (name: string) => Promise<unknown> };

/** Async work of the component's own: its result reaches the browser as a record. */
export function Later(props: Props<LaterData>) {
  const [clicks, setClicks] = createSignal(0);
  const later = createMemo(() => props.data.compute(props.data.name));
  return (
    <section>
      <Loading fallback="waiting">
        <p data-testid="later">{`Hello ${later() as string}`}</p>
      </Loading>
      <button data-testid="count" onClick={() => setClicks(clicks() + 1)}>
        {String(clicks())}
      </button>
    </section>
  );
}

/** A rejection the component handles itself. */
export function Guarded(props: Props<LaterData>) {
  const later = createMemo(() => props.data.compute(props.data.name));
  return (
    <Errored fallback={(error) => <p data-testid="caught">{(error() as Error).message}</p>}>
      <Loading fallback="waiting">
        <p>{later() as string}</p>
      </Loading>
    </Errored>
  );
}

/** The value `data.throws` thrown while rendering, on the side given. */
export function Throwing(props: Props<{ throws: unknown; on?: "server" | "browser" }>) {
  const data = untrack(() => props.data);
  if ((data.on ?? "server") === (isServer ? "server" : "browser")) throw data.throws;
  return <p>rendered</p>;
}

/** Throws from a computation of its own, which stops Solid where no boundary takes it. */
export function Halting(props: Props<{ on: "browser" }>) {
  const value = createMemo(() => {
    if (!isServer) throw new Error("boom");
    return props.data.on;
  });
  return <p>{value()}</p>;
}
