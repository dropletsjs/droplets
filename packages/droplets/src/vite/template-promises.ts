// Dev and build only: Handlebars cannot wait, so its renderer awaits every promise first, and says so.
import { logger } from "../core/logger.ts";
import { HANDLEBARS_DATA_PROMISE } from "../errors/renderers.ts";
import type { TransportedEntry } from "../runtime/payload-wire.ts";

const TEMPLATE_RENDERERS: ReadonlySet<string> = new Set(["handlebars"]);

export type PromiseWarningInput = {
  droplet: string;
  renderer: string | undefined;
  tables: ReadonlyArray<readonly TransportedEntry[] | undefined>;
};

export function createPromiseWarning(): (input: PromiseWarningInput) => void {
  const warned = new Set<string>();
  return ({ droplet, renderer, tables }) => {
    if (renderer === undefined || !TEMPLATE_RENDERERS.has(renderer) || warned.has(droplet)) return;
    if (!tables.some((table) => table?.some(([, name]) => name === "Promise"))) return;
    warned.add(droplet);
    logger.report({ message: HANDLEBARS_DATA_PROMISE, droplet });
  };
}
