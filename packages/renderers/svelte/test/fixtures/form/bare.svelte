<!-- `{@attach}` without options. -->
<script lang="ts">
  import { enhanceDropletForm } from "../../../src/form.svelte.js";

  let { url }: { url: string } = $props();
</script>

<form method="post" action={url} {@attach enhanceDropletForm()}><input name="name" value="Ada" /></form>
