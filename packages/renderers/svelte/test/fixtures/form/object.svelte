<!-- `{@attach}` with an object that reads the props: Svelte attaches the form again when they change. -->
<script lang="ts">
  import type { EnhanceOptions } from "@dropletsjs/droplets/enhance";
  import { enhanceDropletForm } from "../../../src/form.svelte.js";

  let { url, action, onSubmit, onResult }: { url: string } & EnhanceOptions = $props();
</script>

<form method="post" action={url} {@attach enhanceDropletForm({ action, onSubmit, onResult })}><input name="name" value="Ada" /></form>
