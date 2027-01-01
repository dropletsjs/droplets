import type { ActionEnhanceOptions, ActionMap, AnyEnhanceOptions } from "@dropletsjs/droplets/enhance";
import type { ActionReturn } from "svelte/action";

/**
 * As an action, `use:enhanceDropletForm` (or
 * `use:enhanceDropletForm={options}`): `enhanceDropletForm` of
 * `$droplets/form` applied to the form, its options following the action's
 * `update`. Typed by `DropletActions` of `./$types` through an
 * instantiation: `enhanceDropletForm<DropletActions>`.
 */
export function enhanceDropletForm<A extends ActionMap = ActionMap>(
  form: HTMLFormElement,
  options?: AnyEnhanceOptions<A> | ActionEnhanceOptions<A>,
): ActionReturn<AnyEnhanceOptions<A> | ActionEnhanceOptions<A> | undefined>;
/**
 * As an attachment, `{@attach enhanceDropletForm(options)}`, always called
 * (`{@attach enhanceDropletForm()}` without options); needs Svelte 5.29.
 * Typed by `DropletActions` of `./$types`:
 * `enhanceDropletForm<DropletActions>(options)`.
 *
 * Options given as a function are read as each submit uses them: `action`
 * and `onSubmit` at the submit, `onResult` once the action answered. Given
 * as an object that reads state, Svelte attaches the form again when that
 * state changes; a submit in flight then ends with the options it started
 * with.
 */
export function enhanceDropletForm<A extends ActionMap = ActionMap>(
  options?: AnyEnhanceOptions<A> | ActionEnhanceOptions<A> | (() => AnyEnhanceOptions<A> | ActionEnhanceOptions<A> | undefined),
): (form: HTMLFormElement) => () => void;
