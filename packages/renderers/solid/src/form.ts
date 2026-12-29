/**
 * `enhanceDropletForm`: progressive enhancement for one form of a Solid
 * droplet, opt-in: a ref (`ref={enhanceDropletForm(options)}`, Solid 2) or a
 * directive (`use:enhanceDropletForm={options}`, Solid 1.9). It applies
 * `enhanceDropletForm` of `$droplets/form` to the form and stops when it
 * goes.
 *
 * ```tsx
 * import { actionUrl } from "$droplets/form";
 * import { enhanceDropletForm } from "@dropletsjs/renderer-solid/form";
 * import type { DropletActions } from "./$types";
 *
 * export default function Cart() {
 *   const add = actionUrl<DropletActions>("add");
 *   return <form method="post" action={add} ref={enhanceDropletForm({ action: "add" })}>…</form>;
 * }
 * ```
 *
 * Without it the form posts as any form does; on the server Solid runs
 * neither.
 */
import {
  enhanceDropletForm as enhance,
  type ActionEnhanceOptions,
  type ActionMap,
  type AnyEnhanceOptions,
  type EnhanceOptions,
} from "@dropletsjs/droplets/enhance";
import { getOwner, onCleanup, type Accessor } from "solid-js";

/**
 * As a directive, `use:enhanceDropletForm` (or
 * `use:enhanceDropletForm={options}`), for Solid 1.9: its value is read as
 * each submit uses it. `use:` needs the function in scope:
 * `void enhanceDropletForm;` keeps the import.
 */
export function enhanceDropletForm(form: HTMLFormElement, value?: Accessor<EnhanceOptions | true | undefined>): void;
/**
 * As a ref, `ref={enhanceDropletForm(options)}`, always called
 * (`ref={enhanceDropletForm()}` without options). Typed by `DropletActions`
 * of `./$types`: `enhanceDropletForm<DropletActions>(options)`.
 *
 * Options given as a function are read as each submit uses them: `action`
 * and `onSubmit` at the submit, `onResult` once the action answered. Given
 * as an object they stay what they were when the form was created.
 */
export function enhanceDropletForm<A extends ActionMap = ActionMap>(
  options?: AnyEnhanceOptions<A> | ActionEnhanceOptions<A> | (() => AnyEnhanceOptions<A> | ActionEnhanceOptions<A> | undefined),
): (form: HTMLFormElement) => void;
export function enhanceDropletForm(
  target?: HTMLFormElement | EnhanceOptions | (() => EnhanceOptions | undefined),
  value?: Accessor<EnhanceOptions | true | undefined>,
): ((form: HTMLFormElement) => void) | undefined {
  if (isForm(target)) {
    const read = (): EnhanceOptions | undefined => {
      const options = value?.();
      return options === true ? undefined : options;
    };
    onCleanup(enhanceWith({ form: target, read }));
    return undefined;
  }
  const read = typeof target === "function" ? target : () => target;
  const stops: Array<() => void> = [];
  // Here, not in the ref: Solid 2 runs a ref where no cleanup can be registered.
  if (getOwner()) {
    onCleanup(() => {
      for (const stop of stops.splice(0)) stop();
    });
  }
  return (form) => void stops.push(enhanceWith({ form, read }));
}

/** `in`, as a control named `nodeType` shadows the property, and no DOM global, so a call on the server is safe. */
function isForm(target: unknown): target is HTMLFormElement {
  return typeof target === "object" && target !== null && "nodeType" in target;
}

type EnhanceWithInput = { form: HTMLFormElement; read: () => EnhanceOptions | undefined };

function enhanceWith({ form, read }: EnhanceWithInput): () => void {
  return enhance(form, {
    get action() {
      return read()?.action;
    },
    onSubmit: (submit) => read()?.onSubmit?.(submit),
    onResult: (result) => {
      const options = read();
      return options?.onResult ? options.onResult(result) : result.update();
    },
  });
}

declare module "solid-js" {
  namespace JSX {
    // biome-ignore lint/style/useConsistentTypeDefinitions: an augmentation of Solid 1.9's directives; `type` cannot merge.
    interface Directives {
      /** `use:enhanceDropletForm` or `use:enhanceDropletForm={{ action, onSubmit, onResult }}`. */
      enhanceDropletForm: EnhanceOptions | true;
    }
  }
}
