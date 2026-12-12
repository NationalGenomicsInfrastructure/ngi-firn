<script setup lang="ts">
/* Secondary facts of a record in one wrapping line. Facts without a value are left out. */
const props = defineProps<{
  facts: { label: string, value?: string | null }[]
}>()

const filled = computed(() => props.facts.filter(fact => fact.value))
</script>

<template>
  <dl
    v-if="filled.length"
    class="flex flex-wrap gap-x-6 gap-y-1 text-[13px]"
  >
    <div
      v-for="fact in filled"
      :key="fact.label"
      class="flex gap-1.5"
    >
      <dt class="text-muted">
        {{ fact.label }}
      </dt>
      <dd class="font-semibold">
        {{ fact.value }}
      </dd>
    </div>
  </dl>
</template>
