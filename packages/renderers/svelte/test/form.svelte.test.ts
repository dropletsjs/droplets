// @vitest-environment happy-dom
import { flushSync, mount, unmount, type Component } from "svelte";
import type { EnhanceOptions, EnhanceResult } from "@dropletsjs/droplets/enhance";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enhanceDropletForm } from "../src/form.svelte.js";
import ActionForm from "./fixtures/form/action.svelte";
import BareForm from "./fixtures/form/bare.svelte";
import FunctionForm from "./fixtures/form/function.svelte";
import ObjectForm from "./fixtures/form/object.svelte";

const LOCATION = "https://drops.example.com";
const OWN = `${LOCATION}/droplets/guestbook`;

type UpdateFormInput = { form: unknown };

// A class: a custom element, the stand-in for the droplet's own.
class FormHost extends HTMLElement {
  forms: unknown[] = [];
  actionTarget() {
    return { droplet: "guestbook", location: LOCATION, build: "b1" };
  }
  async updateForm({ form }: UpdateFormInput) {
    this.forms.push(form);
  }
}
customElements.define("form-host", FormHost);

const SUCCESS = { type: "success", status: 200, data: { message: "Thanks, Ada" } };
const FAILURE = { type: "failure", status: 422, data: { message: "A name, please" } };
const REDIRECT = { type: "redirect", status: 303, location: "https://shop.example.com/bye" };

type FormProps = { url: string } & EnhanceOptions;

let posts: string[];
let answer: () => Response | Promise<Response>;
/** Submits nothing prevented: the browser's. */
let native: number;
/** The submit listeners added to a form: one per attachment. */
let attached: number;
let cleanup: (() => void) | undefined;

beforeEach(() => {
  posts = [];
  native = 0;
  attached = 0;
  answer = () => Response.json(SUCCESS);
  vi.stubGlobal("fetch", async (url: string) => {
    posts.push(url);
    return answer();
  });
  const add = HTMLFormElement.prototype.addEventListener;
  vi.spyOn(HTMLFormElement.prototype, "addEventListener").mockImplementation(function (this: HTMLFormElement, ...args) {
    if (args[0] === "submit") attached++;
    return add.apply(this, args);
  });
  document.addEventListener("submit", onNative);
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.removeEventListener("submit", onNative);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function onNative(event: Event): void {
  if (!event.defaultPrevented) native++;
  event.preventDefault();
}

type RenderInput = { component: Component<FormProps>; props?: EnhanceOptions };

function render({ component, props: options = {} }: RenderInput) {
  const host = new FormHost();
  host.dataset["droplet"] = "guestbook";
  document.body.append(host);
  const props = $state<FormProps>({ url: OWN, ...options });
  const instance = mount(component, { target: host, props });
  flushSync();
  cleanup = () => void unmount(instance);
  const form = host.querySelector("form") ?? expect.unreachable("form");
  return { host, props, form, release: () => unmount(instance) };
}

type HeldAnswer = { release: () => void };

/** Holds the action's answer until `release()`. */
function holdAnswer(): HeldAnswer {
  let release = (): void => {};
  const held = new Promise<Response>((resolve) => {
    release = () => resolve(Response.json(SUCCESS));
  });
  answer = () => held;
  return { release };
}

type SubmitInput = { form: HTMLFormElement };

function submit({ form }: SubmitInput): void {
  form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }));
}

const FORMS: Array<{ name: string; component: Component<FormProps> }> = [
  { name: "{@attach enhanceDropletForm()}", component: BareForm },
  { name: "{@attach enhanceDropletForm(options)}", component: ObjectForm },
  { name: "{@attach enhanceDropletForm(() => options)}", component: FunctionForm },
  { name: "use:enhanceDropletForm={options}", component: ActionForm },
];
const WITH_OPTIONS = FORMS.filter(({ component }) => component !== BareForm);

describe.each(FORMS)("$name", ({ component }) => {
  it("shows a success and a failure in place, and follows a redirect", async () => {
    const assign = vi.spyOn(globalThis.location, "assign").mockImplementation(() => {});
    const { host, form } = render({ component });
    submit({ form });
    await vi.waitFor(() => expect(host.forms).toEqual([SUCCESS.data]));
    answer = () => Response.json(FAILURE, { status: 422 });
    submit({ form });
    await vi.waitFor(() => expect(host.forms).toEqual([SUCCESS.data, FAILURE.data]));
    expect(assign).not.toHaveBeenCalled();
    answer = () => Response.json(REDIRECT);
    submit({ form });
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT.location));
    expect(posts).toEqual([OWN, OWN, OWN]);
    expect(native).toBe(0);
  });

  it("leaves the form to the browser once the component is gone", async () => {
    const { host, form, release } = render({ component });
    submit({ form });
    await vi.waitFor(() => expect(host.forms).toHaveLength(1));
    await release();
    host.append(form);
    submit({ form });
    expect(native).toBe(1);
    expect(posts).toEqual([OWN]);
  });
});

describe.each(WITH_OPTIONS)("$name", ({ component }) => {
  it("takes action, onSubmit and onResult", async () => {
    const results: EnhanceResult[] = [];
    const { host, form, props } = render({
      component,
      props: { action: "sign", onResult: (result) => void results.push(result) },
    });
    // The form posts to `default`, not to `sign`.
    submit({ form });
    expect([native, posts.length]).toEqual([1, 0]);

    props.action = "default";
    flushSync();
    submit({ form });
    await vi.waitFor(() => expect(results).toMatchObject([SUCCESS]));
    expect(host.forms).toEqual([]);

    props.onSubmit = ({ cancel }) => cancel();
    flushSync();
    submit({ form });
    expect([native, posts.length]).toEqual([1, 1]);
  });
});

type InFlightInput = { component: Component<FormProps> };

/** Changes `onResult` while a submit waits for its answer, and submits again meanwhile. */
async function changeInFlight({ component }: InFlightInput): Promise<string[]> {
  const got: string[] = [];
  const { form, props } = render({ component, props: { onResult: () => void got.push("before") } });
  const { release } = holdAnswer();
  submit({ form });
  props.onResult = () => void got.push("after");
  flushSync();
  // Still one submit in flight: this one is ignored, never the browser's.
  submit({ form });
  release();
  await vi.waitFor(() => expect(got).toHaveLength(1));
  expect(posts).toEqual([OWN]);
  expect(native).toBe(0);

  answer = () => Response.json(SUCCESS);
  submit({ form });
  await vi.waitFor(() => expect(got).toHaveLength(2));
  expect(posts).toHaveLength(2);
  return got;
}

describe("options that change", () => {
  it("as a function: read by each submit, the form attached once", async () => {
    expect(await changeInFlight({ component: FunctionForm })).toEqual(["after", "after"]);
    expect(attached).toBe(1);
  });

  it("as an object: the form is attached again, and a submit in flight ends with the options it started with", async () => {
    expect(await changeInFlight({ component: ObjectForm })).toEqual(["before", "after"]);
    expect(attached).toBe(2);
  });

  it("as use: they follow the action's update, the form bound once", async () => {
    expect(await changeInFlight({ component: ActionForm })).toEqual(["after", "after"]);
    expect(attached).toBe(1);
  });
});

describe("the form", () => {
  it("is an action's by being a node, whatever its controls are named", () => {
    const { form } = render({ component: ActionForm });
    const input = form.querySelector("input") ?? expect.unreachable("input");
    input.name = "nodeType";
    expect(enhanceDropletForm(form)).toHaveProperty("destroy");
  });
});
