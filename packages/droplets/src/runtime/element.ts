import { html, raw } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";
import type { FragmentDataEncoding } from "../core/config.ts";

export type DropletElementProps = {
  /** Tag name of the host element, from `config.element`. */
  element: string;
  /**
   * Droplet id: its folder name. Where its JavaScript, CSS
   * and data load from is not in the markup: the browser takes it from the
   * URL the page loaded `/index.js` from.
   */
  droplet: string;
  /**
   * The data envelope, inlined so hydration skips a round trip: under
   * `dataPayload`, `"data"` (what the component gets, or the error) or
   * `"server"` (the server load's data, for the browser's `load`).
   */
  dropletData: string;
  /** The name `dropletData` goes under. Default `"data"`. */
  dataPayload?: "data" | "server" | undefined;
  /** How `dropletData` and `dropletContext` are written: escaped JSON (`"plain"`) or base64. */
  dataEncoding: FragmentDataEncoding;
  /** The request context, for client-side refetches. */
  dropletContext?: string;
  /** Same payload as `dropletContext`, base64 as an attribute, when no SSR happened. */
  contextAttr?: string | undefined;
  /**
   * A load failed: `html` and `dropletData` belong to `+error.*`, which the
   * client hydrates instead of the droplet.
   */
  error?: boolean | undefined;
  /** The build that rendered it, so a loader from another build can tell. */
  build?: string | undefined;
  /** The id of the server render, for engines that key hydration by it. */
  renderId?: string | undefined;
  /**
   * `/droplets/<id>/style.css` on the public origin, when the droplet has
   * styles: linked inside the element, so its markup never shows unstyled
   * and nothing lands in the host's `<head>`.
   */
  stylesheet?: string | undefined;
  html: string;
};

type Html = HtmlEscapedString | Promise<HtmlEscapedString>;

type PayloadScriptInput = { name: "context" | "data" | "server"; payload: string; encoding: FragmentDataEncoding };

const PAYLOAD_TYPES = { plain: "application/json", base64: "application/text" } as const;

/** An inline payload, `<script data-droplet-payload="<name>">`: the one marker attribute names what it carries, `type` how. */
function payloadScript({ name, payload, encoding }: PayloadScriptInput): Html | string {
  if (!payload) return "";
  // Escaped JSON or base64: HTML escaping has nothing left to change, and would corrupt the JSON.
  return html`<script type="${PAYLOAD_TYPES[encoding]}" data-droplet-payload="${name}">${raw(payload)}</script>`;
}

/**
 * The droplet itself: a custom element wrapping SSR output plus the payloads
 * the client needs. Served as the fragment at `/droplets/<id>`.
 */
export function dropletElement(props: DropletElementProps): Html {
  const contextAttribute = props.contextAttr ? html` data-droplet-context="${props.contextAttr}"` : "";
  const buildAttribute = props.build ? html` data-droplet-build="${props.build}"` : "";
  const renderAttribute = props.renderId ? html` data-droplet-render="${props.renderId}"` : "";
  const errorAttribute = props.error ? raw(" data-droplet-error") : "";

  // The tag name is validated in resolveConfig; it is never user input.
  const tag = raw(props.element);
  return html`<${tag} data-droplet="${props.droplet}"${buildAttribute}${renderAttribute}${contextAttribute}${errorAttribute}>${payloadScript(
    {
      name: "context",
      payload: props.dropletContext ?? "",
      encoding: props.dataEncoding,
    },
  )}${payloadScript({ name: props.dataPayload ?? "data", payload: props.dropletData, encoding: props.dataEncoding })}${
    props.stylesheet ? html`<link rel="stylesheet" href="${props.stylesheet}" data-droplet-style>` : ""
  }<div style="display: contents" data-droplet-entry>${raw(props.html)}</div></${tag}>`;
}
