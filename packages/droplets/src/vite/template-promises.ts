/**
 * The warning for a promise in a template droplet's data, under `vite dev`
 * and in the build's prerender: Handlebars has no way to wait, so its
 * renderer awaits every promise first. Read from the render's wire forms,
 * which list every promise as a `Promise` entry; a production server never
 * runs this module.
 *
 * @module
 */
import { logger } from "../core/logger.ts";
import { HANDLEBARS_DATA_PROMISE } from "../errors/renderers.ts";
import type { TransportedEntry } from "../runtime/payload-wire.ts";

/** Renderers whose templates cannot wait, by name. */
const TEMPLATE_RENDERERS: ReadonlySet<string> = new Set(["handlebars"]);

export type PromiseWarningInput = {
  droplet: string;
  /** The droplet's renderer, by name. */
  renderer: string | undefined;
  /** The `transported` tables of what the render sends: server data, `load`'s result. */
  tables: ReadonlyArray<readonly TransportedEntry[] | undefined>;
};

/** Warns once per droplet; a warner of its own per dev server or build. */
export function createPromiseWarning(): (input: PromiseWarningInput) => void {
  const warned = new Set<string>();
  return ({ droplet, renderer, tables }) => {
    if (renderer === undefined || !TEMPLATE_RENDERERS.has(renderer) || warned.has(droplet)) return;
    if (!tables.some((table) => table?.some(([, name]) => name === "Promise"))) return;
    warned.add(droplet);
    logger.report({ message: HANDLEBARS_DATA_PROMISE, droplet });
  };
}
