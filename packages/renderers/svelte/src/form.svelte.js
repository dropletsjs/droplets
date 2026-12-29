/**
 * `@dropletsjs/renderer-svelte/form`: `enhanceDropletForm`, progressive
 * enhancement for one form of a Svelte droplet, opt-in: an attachment
 * (`{@attach enhanceDropletForm(options)}`, Svelte 5.29 or later) or an
 * action (`use:enhanceDropletForm={options}`, any Svelte 5). It applies
 * `enhanceDropletForm` of `$droplets/form` to the form and stops when it
 * goes.
 *
 * ```svelte
 * <script lang="ts">
 *   import { actionUrl } from "$droplets/form";
 *   import { enhanceDropletForm } from "@dropletsjs/renderer-svelte/form";
 *   import type { DropletActions } from "./$types";
 *   const add = actionUrl<DropletActions>("add");
 * </script>
 *
 * <form method="post" action={add} {@attach enhanceDropletForm({ action: "add" })}>…</form>
 * ```
 *
 * Without it the form posts as any form does; on the server Svelte runs
 * neither. Shipped as source like the renderer's `.svelte` files.
 */
import { enhanceDropletForm as enhance } from "@dropletsjs/droplets/enhance";

/** @typedef {import("@dropletsjs/droplets/enhance").EnhanceOptions} EnhanceOptions */

/**
 * @param {HTMLFormElement | EnhanceOptions | (() => EnhanceOptions | undefined)} [target]
 * @param {EnhanceOptions} [options]
 */
export function enhanceDropletForm(target, options) {
  // `in`, as a control named `nodeType` shadows the property, and no DOM
  // global, so a call on the server is safe.
  if (target && typeof target === "object" && "nodeType" in target) {
    let current = options;
    return {
      /** @param {EnhanceOptions} [next] */
      update(next) {
        current = next;
      },
      destroy: enhanceWith(target, () => current),
    };
  }
  const read = typeof target === "function" ? target : () => target;
  /** @param {HTMLFormElement} form */
  return (form) => enhanceWith(form, read);
}

/**
 * Calls `read` only as a submit needs the options, never while the form is
 * attached: Svelte would track what it reads and attach the form again.
 *
 * @param {HTMLFormElement} form
 * @param {() => EnhanceOptions | undefined} read
 */
function enhanceWith(form, read) {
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
