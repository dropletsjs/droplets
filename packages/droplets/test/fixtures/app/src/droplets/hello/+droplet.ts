import { browser } from "$droplets/env";
import type { Money } from "../../hooks.ts";

type ServerData = {
  who: string;
  when: Date;
  tags: Map<string, string>;
  seen: Set<number>;
  link: URL;
  big: bigint;
  price: Money;
  later: Promise<string>;
  deep: { list: Promise<string>[] };
};

/** What the transported values say, read through their own methods: text any engine renders. */
const kindsOf = (data: ServerData) =>
  [data.tags.get("a"), data.seen.has(1), data.link.hostname, String(data.big + 1n), data.when.toISOString(), data.price.format()].join(" ");

/** Counts its runs where the conformance suite set the list: in the browser. */
const counted = globalThis as { conformanceLoads?: string[] };

export const load = ({ data }: { data: ServerData }) => {
  counted.conformanceLoads?.push(data.who);
  if (browser && data.who === "boom") throw new Error("browser boom");
  return { ...data, greeting: `Hello ${data.who}!`, kinds: kindsOf(data) };
};

export const handleError = ({ error }: { error: unknown }) => ({
  error: { message: `[hello] ${(error as { message?: string }).message ?? "?"}` },
});
