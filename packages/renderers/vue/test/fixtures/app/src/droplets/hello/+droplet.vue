<script lang="ts">
export const ssr = true;
export const hydrate = true;
</script>

<script setup lang="ts">
import { ref } from "vue";
import type { DropletProps } from "@dropletsjs/renderer-vue";
import { DropletChildren } from "@dropletsjs/renderer-vue/children";
import { promised } from "../../lib/promised.ts";

const props = defineProps<DropletProps<{ greeting: string; kinds: string; later: Promise<string>; deep: { list: Promise<string>[] } }>>();
// The value when hydrating, a promise when mounted from scratch: the
// renderer's <Suspense> waits, and a rejection reaches its error boundary.
const { greeting, kinds, later, deep } = await props.data;
const promises = promised(later, deep.list[0]);
const awaited = await later;
const clicks = ref(0);
</script>

<template>
  <section>
    <h1 data-testid="greeting">{{ greeting }}</h1>
    <p data-testid="kinds">{{ kinds }}</p>
    <p data-testid="promised">{{ promises }}</p>
    <p data-testid="awaited">{{ awaited }}</p>
    <button data-testid="count" @click="clicks += 1">{{ clicks }}</button>
    <div data-testid="children"><DropletChildren /></div>
  </section>
</template>
