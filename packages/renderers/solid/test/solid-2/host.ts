/** What the element gives the renderer in the browser, recorded. */
import type { ClientRenderContext, DropletChildrenHost } from "@dropletsjs/droplets";
import { expect } from "vitest";

export type RecordingHost = DropletChildrenHost & { filled: Element[]; emptied: Array<[marker: Element, wasConnected: boolean]> };

export function recordingHost(): RecordingHost {
  const filled: Element[] = [];
  const emptied: RecordingHost["emptied"] = [];
  return {
    filled,
    emptied,
    fill: (marker) => void filled.push(marker),
    empty: (marker) => void emptied.push([marker, marker.isConnected]),
  };
}

type ContextForInput = {
  target: HTMLElement;
  renderId?: string;
  children?: DropletChildrenHost;
  records?: unknown;
  error?: ClientRenderContext["error"];
};

export function contextFor({ target, renderId = "r1", children = recordingHost(), records, error }: ContextForInput): ClientRenderContext {
  return {
    droplet: "hello",
    kind: "droplet",
    renderId,
    children,
    markers: () => Array.from(target.querySelectorAll("[data-droplet-children]")),
    actionUrl: (name) => `https://drops.test/droplets/hello${name ? `?/${name}` : ""}`,
    ...(records === undefined ? {} : { records }),
    ...(error ? { error } : {}),
  };
}

type TargetInput = { html?: string };

export function targetWith({ html = "" }: TargetInput = {}): HTMLElement {
  const target = document.createElement("div");
  target.innerHTML = html;
  document.body.append(target);
  return target;
}

type ByTestIdInput = { root: ParentNode; id: string };

export function byTestId({ root, id }: ByTestIdInput): HTMLElement {
  return root.querySelector<HTMLElement>(`[data-testid=${id}]`) ?? expect.unreachable(id);
}
