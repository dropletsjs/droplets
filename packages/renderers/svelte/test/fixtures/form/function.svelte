<!-- `{@attach}` with a function: the props are read as a submit uses them. -->
<script lang="ts">
  import type { EnhanceOptions } from "@dropletsjs/droplets/enhance";
  import { enhanceDropletForm } from "../../../src/form.svelte.js";

  let { url, action, onSubmit, onResult }: { url: string } & EnhanceOptions = $props();
</script>

<form method="post" action={url} {@attach enhanceDropletForm(() => ({ action, onSubmit, onResult }))}><input name="name" value="Ada" /></form>
