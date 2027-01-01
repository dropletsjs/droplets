<!-- `use:`, for Svelte before 5.29: its options follow the props. -->
<script lang="ts">
  import type { EnhanceOptions } from "@dropletsjs/droplets/enhance";
  import { enhanceDropletForm } from "../../../src/form.svelte.js";

  let { url, action, onSubmit, onResult }: { url: string } & EnhanceOptions = $props();
</script>

<form method="post" action={url} use:enhanceDropletForm={{ action, onSubmit, onResult }}><input name="name" value="Ada" /></form>
