/**
 * The server side of the Handlebars renderer: the compiled template called
 * with `{ data }` or `{ error }` as its context. `{{{children}}}` is a
 * helper of the runtime environment and outputs the children marker;
 * `{{action "add"}}` outputs the URL a form posts to. A template cannot
 * wait: the promises in `data` reach it as their values.
 */
import type { ComponentModule, RenderProps, ServerRenderContext, ServerRenderOutput } from "@dropletsjs/droplets";
import { awaitedData, templateOf } from "./runtime.ts";

export async function render(module: ComponentModule, props: RenderProps, context: ServerRenderContext): Promise<ServerRenderOutput> {
  const template = templateOf({ module, where: context });
  const shown = "data" in props ? { ...props, data: await awaitedData({ value: props.data }) } : props;
  // The context is the props as they are: `{{data.title}}`, `{{error.message}}`.
  // The render's ids travel as data variables: `{{@droplet}}`, `{{@renderId}}`;
  // `actionUrl` with them, for `{{action}}`.
  return template(shown, {
    data: { droplet: context.droplet, kind: context.kind, renderId: context.renderId, actionUrl: context.actionUrl },
  });
}
