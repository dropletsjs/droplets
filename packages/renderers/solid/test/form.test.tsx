import type { EnhanceOptions, EnhanceResult } from "@dropletsjs/droplets/enhance";
import { createRoot, createSignal, flush, Show } from "solid-js";
import { render as solidRender } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enhanceDropletForm } from "../src/form.ts";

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

/** A form of a component, and its options as a signal of it. */
type FormProps = { options: EnhanceOptions };

function BareForm() {
  return (
    <form method="post" action={OWN} ref={enhanceDropletForm()}>
      <input name="name" value="Ada" />
    </form>
  );
}

function ObjectForm(props: FormProps) {
  return (
    <form
      method="post"
      action={OWN}
      ref={enhanceDropletForm({
        get action() {
          return props.options.action as undefined;
        },
        onSubmit: (submit) => props.options.onSubmit?.(submit),
        onResult: (result: EnhanceResult) => (props.options.onResult ? props.options.onResult(result) : result.update()),
      })}
    >
      <input name="name" value="Ada" />
    </form>
  );
}

function FunctionForm(props: FormProps) {
  return (
    <form method="post" action={OWN} ref={enhanceDropletForm(() => props.options as object)}>
      <input name="name" value="Ada" />
    </form>
  );
}

let posts: string[];
let answer: () => Response | Promise<Response>;
/** Submits nothing prevented: the browser's. */
let native: number;
/** The submit listeners added to a form. */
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
  vi.spyOn(console, "warn");
  document.addEventListener("submit", onNative);
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  // Solid's development build says so when a ref registers a cleanup.
  expect(console.warn).not.toHaveBeenCalled();
  document.removeEventListener("submit", onNative);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function onNative(event: Event): void {
  if (!event.defaultPrevented) native++;
  event.preventDefault();
}

type RenderInput = { component: (props: FormProps) => unknown; options?: EnhanceOptions };

function render({ component: Form, options: initial = {} }: RenderInput) {
  const host = new FormHost();
  host.dataset["droplet"] = "guestbook";
  document.body.append(host);
  const [options, setOptions] = createSignal(initial);
  const [isShown, setShown] = createSignal(true);
  const View = Form as (props: FormProps) => Element;
  cleanup = solidRender(
    () => (
      <Show when={isShown()}>
        <View options={options()} />
      </Show>
    ),
    host,
  );
  const form = host.querySelector("form") ?? expect.unreachable("form");
  return {
    host,
    form,
    set(next: EnhanceOptions) {
      setOptions(() => next);
      flush();
    },
    release() {
      setShown(false);
      flush();
    },
  };
}

type SubmitInput = { form: HTMLFormElement };

function submit({ form }: SubmitInput): void {
  form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }));
}

const FORMS = [
  { name: "ref={enhanceDropletForm()}", component: BareForm },
  { name: "ref={enhanceDropletForm(options)}", component: ObjectForm },
  { name: "ref={enhanceDropletForm(() => options)}", component: FunctionForm },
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

  it("leaves the form to the browser once the form is gone from the component", async () => {
    const { host, form, release } = render({ component });
    submit({ form });
    await vi.waitFor(() => expect(host.forms).toHaveLength(1));
    release();
    host.append(form);
    submit({ form });
    expect(native).toBe(1);
    expect(posts).toEqual([OWN]);
  });
});

describe.each(WITH_OPTIONS)("$name", ({ component }) => {
  it("takes action, onSubmit and onResult", async () => {
    const results: EnhanceResult[] = [];
    const onResult = (result: EnhanceResult) => void results.push(result);
    const { host, form, set } = render({ component, options: { action: "sign", onResult } });
    // The form posts to `default`, not to `sign`.
    submit({ form });
    expect([native, posts.length]).toEqual([1, 0]);

    set({ action: "default", onResult });
    submit({ form });
    await vi.waitFor(() => expect(results).toMatchObject([SUCCESS]));
    expect(host.forms).toEqual([]);

    set({ action: "default", onSubmit: ({ cancel }) => cancel() });
    submit({ form });
    expect([native, posts.length]).toEqual([1, 1]);
  });
});

describe("options that change", () => {
  it("as a function: read as each submit uses them, one in flight included, the form bound once", async () => {
    const got: string[] = [];
    const { form, set } = render({ component: FunctionForm, options: { onResult: () => void got.push("before") } });
    let release = (): void => {};
    answer = () => new Promise((resolve) => (release = () => resolve(Response.json(SUCCESS))));
    submit({ form });
    set({ onResult: () => void got.push("after") });
    release();
    await vi.waitFor(() => expect(got).toEqual(["after"]));
    expect(attached).toBe(1);
    expect(native).toBe(0);
  });
});

describe("use:enhanceDropletForm, as Solid 1.9 calls a directive", () => {
  it("binds the form it is given, reads the value at each submit, and stops with its owner", async () => {
    const { form, release } = render({ component: () => <form method="post" action={OWN} /> });
    const results: string[] = [];
    let value: EnhanceOptions | true = true;
    const stop = createRoot((dispose) => {
      expect(enhanceDropletForm(form, () => value)).toBeUndefined();
      return dispose;
    });
    submit({ form });
    await vi.waitFor(() => expect((form.parentElement as FormHost).forms).toEqual([SUCCESS.data]));
    value = { onResult: ({ type }) => void results.push(type) };
    submit({ form });
    await vi.waitFor(() => expect(results).toEqual(["success"]));
    stop();
    submit({ form });
    expect(native).toBe(1);
    release();
  });

  it("knows a form by its being a node, whatever its controls are named", () => {
    const { form } = render({ component: BareForm });
    const input = form.querySelector("input") ?? expect.unreachable("input");
    input.name = "nodeType";
    createRoot((dispose) => {
      expect(enhanceDropletForm(form)).toBeUndefined();
      dispose();
    });
  });
});
