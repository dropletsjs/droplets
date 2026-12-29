import { createMemo } from "solid-js";
import { Card } from "../../lib/Card.tsx";
// Generated from this folder's files: `data` is what `load` in +droplet.ts returns.
import type { DropletProps } from "./$types";

export const ssr = true;
export const hydrate = true;

export default function SolidSsrHydrate(props: DropletProps) {
  // The value the server rendered with when hydrating; a promise when the
  // element mounts it fresh: a memo awaits either.
  const facts = createMemo(() => props.data);
  return <Card mode="ssr-hydrate" data={facts()} />;
}
