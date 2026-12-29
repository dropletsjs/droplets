<!--
  svelte-check reads this (`pnpm typecheck`): both forms of
  `enhanceDropletForm`, typed by the droplet's actions.
-->
<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import { enhanceDropletForm } from "../../src/form.svelte.js";

  type Actions = { add: { added: string }; remove: { removed: number } };
  const enhanceAction = enhanceDropletForm<Actions>;
  let added = $state("");

  // What `{@attach}` takes. Without the call it is the action, whose return is no cleanup function.
  // @ts-expect-error
  const uncalled: Attachment<HTMLFormElement> = enhanceDropletForm;
  // @ts-expect-error
  enhanceDropletForm<Actions>({ action: "ad" });
  // @ts-expect-error
  enhanceDropletForm<Actions>(() => ({ action: "ad" }));
</script>

<form {@attach enhanceDropletForm()}></form>
<form {@attach enhanceDropletForm({ action: "add", onResult: (result) => result.update() })}></form>
<form {@attach enhanceDropletForm<Actions>()}></form>
<form
  {@attach enhanceDropletForm<Actions>({
    action: "add",
    onResult: ({ type, data }) => {
      if (type !== "redirect") added = data.added;
    },
  })}
></form>
<form
  {@attach enhanceDropletForm<Actions>(() => ({
    action: "add",
    onResult: ({ type, data }) => {
      if (type !== "redirect") added = data.added;
    },
  }))}
></form>
<form use:enhanceDropletForm></form>
<form
  use:enhanceAction={{
    action: "add",
    onResult: ({ type, data }) => {
      if (type !== "redirect") added = data.added;
    },
  }}
></form>
<p>{added}{typeof uncalled}</p>
