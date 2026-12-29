import { createMemo } from "solid-js";
import { Card } from "../../lib/Card.tsx";
// Generated from this folder's files: `data` is what `load` in +droplet.ts returns.
import type { DropletProps } from "./$types";

export const ssr = true;
export const hydrate = false;

export default function SolidSsrNoHydrate(props: DropletProps) {
  // Server HTML only: the value the loads returned (typed as maybe a promise, which a memo awaits).
  const facts = createMemo(() => props.data);
  return <Card mode="ssr-nohydrate" data={facts()} />;
}
