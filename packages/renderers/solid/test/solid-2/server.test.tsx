import type { ServerRenderContext, ServerRenderOutput } from "@dropletsjs/droplets";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemo } from "solid-js";
import { configureServerErrors } from "@solidjs/web";
import { render } from "../../src/solid-2/server.ts";
import { Guarded, Hello, Later, Oops, Throwing } from "./components.tsx";

const actionUrl = (name?: string) => `https://drops.test/droplets/hello${name ? `?/${name}` : ""}`;
type RenderedInput = { component: unknown; props?: object; renderId?: string; kind?: ServerRenderContext["kind"] };

async function rendered({ component, props = {}, renderId = "r1", kind = "droplet" }: RenderedInput) {
  const output: ServerRenderOutput = await render({ default: component }, props as never, { droplet: "hello", kind, renderId, actionUrl });
  return typeof output === "string" ? { html: output, records: undefined } : { html: output.html, records: output.records };
}

afterEach(() => {
  configureServerErrors({});
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("render()", () => {
  it("renders the children marker exactly, without hydration attributes on it", async () => {
    const { html, records } = await rendered({ component: Hello, props: { data: { greeting: "Hello Ana!" } } });
    expect(html).toContain('<h1 data-testid="greeting">Hello Ana!</h1>');
    expect(html).toContain('<div data-testid="children"><div data-droplet-children style="display: contents"></div></div>');
    expect(html.match(/data-droplet-children/g)).toHaveLength(1);
    // Nothing async: nothing for hydration to read.
    expect(records).toBeUndefined();
  });

  it("keys the hydration ids by core's renderId, so droplets on one page never share keys", async () => {
    const one = await rendered({ component: Hello, props: { data: { greeting: "one" } }, renderId: "abc123" });
    const two = await rendered({ component: Hello, props: { data: { greeting: "two" } }, renderId: "xyz789" });
    expect(one.html).toMatch(/^<section _hk=abc123/);
    expect(two.html).toMatch(/^<section _hk=xyz789/);
  });

  it("renders an error page with several roots, each keyed", async () => {
    const { html } = await rendered({ component: Oops, props: { error: { message: "Sorry" } }, renderId: "e1", kind: "error" });
    expect(html).toMatch(/^<p _hk=e1\w+ data-testid="oops">Sorry<\/p><div _hk=e1\w+>/);
  });

  it("escapes what the loads return", async () => {
    const { html } = await rendered({ component: Hello, props: { data: { greeting: "<b>&</b>" } } });
    expect(html).toContain("&lt;b>&amp;&lt;/b>");
  });

  it("refuses a module without a component", async () => {
    await expect(rendered({ component: 42 })).rejects.toThrow(/not a Solid component/);
  });
});

describe("render(), with async work in the component", () => {
  it("awaits it, and returns what it settled to as records, with no script in the HTML", async () => {
    const compute = async (name: string) => name.toUpperCase();
    const { html, records } = await rendered({ component: Later, props: { data: { name: "ana", compute } } });
    expect(html).toContain("Hello ANA");
    expect(html).not.toMatch(/<script|<template|waiting/);
    expect(records).toContainEqual([expect.stringMatching(/^r1/), "promise", "ANA"]);
    // Plain data: what core's payload encoder takes.
    expect(JSON.parse(JSON.stringify(records))).toEqual(records);
  });

  it("records a rejection the component handled as its message alone, and logs the error in production", async () => {
    vi.stubEnv("DEV", false);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = Object.assign(new Error("no such name"), { secret: "s3cret" });
    const compute = () => Promise.reject(failure);
    const { html, records } = await rendered({ component: Guarded, props: { data: { name: "ana", compute } } });
    expect(html).toContain('data-testid="caught"');
    expect(JSON.stringify(records)).not.toContain("s3cret");
    expect(records).toContainEqual([expect.any(String), expect.stringMatching(/^(error|rejected)$/), expect.any(String)]);
    expect(logged.mock.calls.flat()).toContain(failure);
  });

  it("asks the project's configureServerErrors hook, which says what the browser reads", async () => {
    const onError = vi.fn(() => new Error("try another name"));
    configureServerErrors({ onError });
    const failure = new Error("no such name");
    const compute = () => Promise.reject(failure);
    const { html } = await rendered({ component: Guarded, props: { data: { name: "ana", compute } } });
    expect(onError).toHaveBeenCalledWith(failure, expect.anything());
    expect(html).toContain("try another name");
  });
});

describe("render(), when the component throws", () => {
  it.each([
    ["a string", "plain"],
    ["an object", { code: 7 }],
    ["undefined", undefined],
  ])("rejects with %s as thrown", async (_, throws) => {
    let thrown: unknown = "nothing";
    await rendered({ component: Throwing, props: { data: { throws } } }).catch((error: unknown) => (thrown = error));
    expect(thrown).toBe(throws);
  });

  it("rejects with what async work outside a boundary rejected with", async () => {
    const failure = { code: 9 };
    function Unguarded(props: { data: { compute: () => Promise<string> } }) {
      const later = createMemo(() => props.data.compute());
      return <p>{later()}</p>;
    }
    await expect(rendered({ component: Unguarded, props: { data: { compute: () => Promise.reject(failure) } } })).rejects.toBe(failure);
  });
});
