/**
 * The server side of the Solid 2 renderer: `renderToStream` from
 * `@solidjs/web`, awaited, so async content is in the HTML; keyed by core's
 * `renderId`, with `children` as a raw SSR node that outputs the children
 * marker. What hydration needs from the render goes back as `records`, plain
 * data for core's payload, never as a script of Solid's.
 */
import type { ComponentModule, RenderProps, ServerRenderContext, ServerRenderOutput } from "@dropletsjs/droplets";
import { createComponent, type Component } from "solid-js";
import { renderToStream, ssr } from "@solidjs/web";
import { COMPONENT_NOT_RENDERABLE, SOLID_ERROR_CONTAINED, dropletsError, formatMessage } from "@dropletsjs/droplets/errors";
import type { HydrationRecord } from "./records.ts";

/**
 * The empty children marker in the HTML, for the element to fill in the
 * browser. A raw `ssr()` node: Solid prints it as is, without the hydration
 * key it gives the root of a compiled template. A function, like its browser
 * counterpart, so a component can treat `children` the same on both sides.
 */
function children(): ReturnType<typeof ssr> {
  return ssr('<div data-droplet-children style="display: contents"></div>');
}

type ComponentOfInput = { module: ComponentModule; context: Pick<ServerRenderContext, "droplet" | "kind"> };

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

type MessageOfInput = { error: unknown };

function messageOf({ error }: MessageOfInput): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return String(message ?? error);
}

/** Solid's own option, missing from its types: what `renderToStream` hands its hydration records to. */
type Serializer = (hooks: { onDone: () => void }) => {
  write(key: string, value: unknown): void;
  flush(): void;
  close(): void;
};

type RecordInput = { records: HydrationRecord[] };

/** Collects the records, each promise once it settled; the render ends when the last one has. */
function collectInto({ records }: RecordInput): Serializer {
  const pending: Promise<void>[] = [];

  async function settle(): Promise<void> {
    while (pending.length > 0) await Promise.all(pending.splice(0));
  }

  return ({ onDone }) => ({
    write(key, value) {
      const record: HydrationRecord = [key, "value"];
      records.push(record);
      if (value instanceof Promise) {
        const settled = value.then(
          (result: unknown) => {
            record[1] = "promise";
            if (result !== undefined) record[2] = result;
          },
          (error: unknown) => {
            record[1] = "rejected";
            record[2] = messageOf({ error });
          },
        );
        pending.push(settled);
      } else if (value instanceof Error) {
        record[1] = "error";
        record[2] = messageOf({ error: value });
      } else if (value !== undefined) {
        record[2] = value;
      }
    },
    flush: () => void settle().then(onDone),
    close() {},
  });
}

type ErrorHook = NonNullable<NonNullable<Parameters<typeof renderToStream>[1]>["onError"]>;

/** The project's `configureServerErrors({ onError })`, which a render's own `onError` would silence. */
function projectErrorHook(): ErrorHook | undefined {
  const slot = (globalThis as Record<symbol, unknown>)[Symbol.for("solid-js/server/errors")] as { hook?: ErrorHook } | undefined;
  return slot?.hook;
}

/** Rendered HTML, with hydration keys that start with `context.renderId`, and the records to hydrate it with. */
export async function render(module: ComponentModule, props: RenderProps, context: ServerRenderContext): Promise<ServerRenderOutput> {
  const component = componentOf({ module, context });
  const records: HydrationRecord[] = [];
  let failure: { error: unknown } | undefined;
  const options: Parameters<typeof renderToStream>[1] & { serializer: Serializer } = {
    // The hydration keys start with `renderId`; the browser hydrates with the
    // same id, so several droplets on one page never share keys.
    renderId: context.renderId,
    noScripts: true,
    serializer: collectInto({ records }),
    onError: (error, site) => {
      const hook = projectErrorHook();
      if (site.handling === "failed") failure = { error };
      // One a boundary took. The development build of Solid logs it itself.
      else if (!hook && !import.meta.env.DEV) {
        console.error(formatMessage({ message: SOLID_ERROR_CONTAINED, droplet: context.droplet }), error);
      }
      return hook?.(error, site);
    },
  };
  const html = await renderToStream(() => createComponent(component, { ...props, children }), options);
  // A render that failed after its first pass resolves, with nothing in it.
  if (failure) throw failure.error;
  return records.length > 0 ? { html, records } : html;
}
