import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { createMemo } from "solid-js";
import { mount, unmount } from "../../src/solid-2/client.ts";
import { update } from "../../src/solid-2/client-dev.ts";
import { Hello, Oops, Throwing, Toggling } from "./components.tsx";
import { byTestId, contextFor, recordingHost, targetWith } from "./host.ts";

let logged: MockInstance[];

beforeEach(() => {
  logged = (["warn", "error"] as const).map((level) => vi.spyOn(console, level));
});

afterEach(() => {
  document.body.replaceChildren();
  // The development build of Solid: whatever it has against the renderer shows here.
  for (const level of logged) expect(level).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe("mount()", () => {
  it("renders the marker in light DOM, reports it to the host, and empties it on unmount", async () => {
    const target = targetWith();
    const children = recordingHost();
    const handle = mount({ default: Hello }, target, { data: { greeting: "Hi" } }, contextFor({ target, children }));

    const marker = target.querySelector<HTMLElement>("[data-testid=children] > [data-droplet-children]");
    expect(marker?.style.display).toBe("contents");
    expect(target.shadowRoot).toBeNull();
    expect(children.filled).toEqual([marker]);
    expect(children.emptied).toEqual([]);

    byTestId({ root: target, id: "count" }).click();
    await vi.waitFor(() => expect(byTestId({ root: target, id: "count" }).textContent).toBe("1"));

    unmount(handle);
    // Emptied while the marker was still in the document.
    expect(children.emptied).toEqual([[marker, true]]);
    expect(target.innerHTML).toBe("");
  });

  it("empties the marker before Solid removes it when a <Show> turns false, and fills the next one", async () => {
    const target = targetWith();
    const children = recordingHost();
    const handle = mount({ default: Toggling }, target, { data: {} }, contextFor({ target, children }));
    const first = target.querySelector("[data-droplet-children]") ?? expect.unreachable("the children marker");
    expect(children.filled).toEqual([first]);

    byTestId({ root: target, id: "toggle" }).click();
    await vi.waitFor(() => expect(children.emptied).toEqual([[first, true]]));
    expect(target.querySelector("[data-droplet-children]")).toBeNull();

    byTestId({ root: target, id: "toggle" }).click();
    await vi.waitFor(() => expect(children.filled).toHaveLength(2));
    const second = target.querySelector("[data-droplet-children]");
    expect(second).not.toBe(first);
    expect(children.filled).toEqual([first, second]);
    unmount(handle);
  });

  it("gives a live instance new props in place", async () => {
    const target = targetWith();
    const handle = mount({ default: Hello }, target, { data: { greeting: "Hi" } }, contextFor({ target }));
    byTestId({ root: target, id: "count" }).click();
    expect(update(handle, { data: { greeting: "Hello again" } })).toBe(true);
    await vi.waitFor(() => expect(byTestId({ root: target, id: "greeting" }).textContent).toBe("Hello again"));
    expect(byTestId({ root: target, id: "count" }).textContent).toBe("1");
    unmount(handle);
    expect(update({}, { data: {} })).toBe(false);
  });
});

describe("mount(), with an error page", () => {
  type FailInput = { component: unknown; data: unknown };

  async function fail({ component, data }: FailInput) {
    const target = targetWith();
    const children = recordingHost();
    const handle = vi.fn(async (_error: unknown) => ({ message: "Sorry" }));
    const error = { module: { default: Oops }, handle };
    const instance = mount({ default: component }, target, { data }, contextFor({ target, children, error }));
    await vi.waitFor(() => expect(byTestId({ root: target, id: "oops" }).textContent).toBe("Sorry"));
    expect(children.filled).toEqual([target.querySelector("[data-droplet-children]")]);
    unmount(instance);
    expect(target.innerHTML).toBe("");
    expect(handle).toHaveBeenCalledTimes(1);
    return handle.mock.calls[0]?.[0];
  }

  it("shows it for a data that rejects, the reason handed to handleError as it is", async () => {
    function Awaiting(props: { data: string }) {
      const data = createMemo(() => props.data);
      return <p>{data()}</p>;
    }
    const failure = { code: 7 };
    expect(await fail({ component: Awaiting, data: Promise.reject(failure) })).toBe(failure);
  });

  it.each([
    ["a string", "plain"],
    ["an object", { code: 7 }],
    ["an Error", new Error("boom")],
    ["undefined", undefined],
  ])("hands %s to handleError as thrown", async (_, throws) => {
    expect(await fail({ component: Throwing, data: { throws, on: "browser" } })).toBe(throws);
  });
});
