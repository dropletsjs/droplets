/**
 * The browser side of the Solid 2 renderer: `render` and `hydrate` from
 * `@solidjs/web`, with `children` as a function that renders the children
 * marker and hands it to the element. The instance handle is Solid's
 * dispose function.
 *
 * A droplet mounted with `data` still to come renders under `<Loading>`
 * inside an `<Errored>`, which shows `+error.tsx` in place of whatever
 * throws while rendering, a rejected `data` included.
 */
import type { ClientRenderContext, ComponentModule, DropletChildrenHost, RenderProps } from "@dropletsjs/droplets";
import {
  createComponent,
  createSignal,
  Errored,
  Loading,
  onCleanup,
  onSettled,
  resetErrorHalt,
  Show,
  untrack,
  type Component,
  type Element as SolidElement,
} from "solid-js";
import { hydrate as solidHydrate, render as solidRender } from "@solidjs/web";
import { ensureHydrationState } from "../client-setup.ts";
import { liveProps, setters, type Handle } from "./live-props.ts";
import { withRecords } from "./records.ts";
import { COMPONENT_NOT_RENDERABLE, dropletsError } from "@dropletsjs/droplets/errors";

/** A fresh marker, as the server prints it. */
function createMarker(): HTMLElement {
  const marker = document.createElement("div");
  marker.setAttribute("data-droplet-children", "");
  marker.style.display = "contents";
  return marker;
}

type ChildrenOfInput = { host: DropletChildrenHost; adopt: () => Element | undefined };

/**
 * The `children` value: a function Solid calls where the component inserts
 * it, inside a render effect, so `onSettled` and `onCleanup` have an owner.
 * It renders the marker, filled by the element once it is in the DOM and
 * emptied before it goes away: Solid runs an owner's cleanups before it
 * recomputes (`<Show>`, a ternary) and removes the old nodes after, so
 * `empty` sees a connected marker.
 *
 * When hydrating, `adopt` hands out the markers the server rendered, in
 * document order: Solid's `insert` keeps a node that is already in place, so
 * nothing is re-created or moved. When mounting, or once they are used up,
 * a fresh marker is created.
 */
function childrenOf({ host, adopt }: ChildrenOfInput): () => SolidElement {
  return () => {
    const marker = adopt() ?? createMarker();
    onSettled(() => host.fill(marker));
    onCleanup(() => host.empty(marker));
    return marker;
  };
}

type ComponentOfInput = { module: ComponentModule; context: Pick<ClientRenderContext, "droplet" | "kind"> };

function componentOf({ module, context }: ComponentOfInput): Component<Record<string, unknown>> {
  const component = module.default;
  if (typeof component !== "function") {
    throw dropletsError({
      message: COMPONENT_NOT_RENDERABLE,
      params: { kind: context.kind, framework: "Solid" },
      droplet: context.droplet,
    });
  }
  return component as Component<Record<string, unknown>>;
}

type Shown = { error: unknown };

/** `<Show>`'s `keyed` overload: `createComponent` takes the other one. */
type KeyedShow = Component<{ when: Shown | undefined; keyed: true; children: (value: Shown) => SolidElement }>;

type WithBoundaryInput = {
  render: () => SolidElement;
  error: NonNullable<ClientRenderContext["error"]>;
  children: () => SolidElement;
  context: ClientRenderContext;
};

/**
 * The error boundary of a mounted droplet: what throws while rendering
 * goes through `handle` (the droplet's `handleError`) into the error page,
 * rendered in its place; nothing while `handle` runs, or when it rejects.
 */
function withBoundary({ render, error, children, context }: WithBoundaryInput): () => SolidElement {
  const errorComponent = componentOf({ module: error.module, context: { ...context, kind: "error" } });
  return () =>
    createComponent(Errored, {
      fallback: (caught: () => unknown) => {
        const [shown, setShown] = createSignal<Shown>();
        error.handle(untrack(caught)).then(
          (value) => setShown({ error: value }),
          () => undefined,
        );
        return createComponent(Show as KeyedShow, {
          get when() {
            return shown();
          },
          keyed: true,
          children: (value) => createComponent(errorComponent, { error: value.error, children }),
        });
      },
      get children() {
        return createComponent(Loading, {
          get children() {
            return render();
          },
        });
      },
    });
}

/**
 * Runs a droplet's first render. One that throws stops Solid for the whole
 * page, every other droplet included; core takes the failed droplet away and
 * shows its error page, so the rest goes on.
 */
function starting<T>(render: () => T): T {
  try {
    return render();
  } catch (error) {
    resetErrorHalt();
    throw error;
  }
}

export function mount(module: ComponentModule, target: HTMLElement, props: RenderProps, context: ClientRenderContext): unknown {
  const component = componentOf({ module, context });
  const children = childrenOf({ host: context.children, adopt: () => undefined });
  const live = liveProps({ props, children });
  const render = () => createComponent(component, live.props);
  const root = context.error ? withBoundary({ render, error: context.error, children, context }) : render;
  const handle = starting(() => solidRender(root, target));
  setters.set(handle, live.set);
  return handle;
}

export function hydrate(module: ComponentModule, target: HTMLElement, props: RenderProps, context: ClientRenderContext): unknown {
  const component = componentOf({ module, context });
  const serverMarkers = context.markers();
  const children = childrenOf({ host: context.children, adopt: () => serverMarkers.shift() });

  // Solid marks hydration as done for the whole page once one is through,
  // and every later `hydrate()` then falls back to a plain render that
  // replaces the server markup. Each droplet hydrates on its own: start
  // afresh, with the state the setup module defined.
  const state = ensureHydrationState();
  state.done = false;

  const live = liveProps({ props, children });
  try {
    const handle = withRecords({
      state,
      records: context.records,
      hydrate: () => starting(() => solidHydrate(() => createComponent(component, live.props), target, { renderId: context.renderId })),
    });
    setters.set(handle, live.set);
    return handle;
  } finally {
    // Hydration is synchronous, as every record is settled: whatever
    // `children` renders from now on (a conditional branch, a hot update)
    // gets a fresh marker.
    serverMarkers.length = 0;
  }
}

export function unmount(instance: unknown): void {
  (instance as Handle)();
}
