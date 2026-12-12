<script setup lang="ts">
/* Read-only facts of a record in captioned columns. */
defineProps<{
  groups: {
    title: string
    facts: { label: string, value?: string | null, valueClass?: string }[]
  }[]
}>()
</script>

<template>
  <div class="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-3">
    <TableFactGroup
      v-for="group in groups"
      :key="group.title"
      :title="group.title"
      :facts="group.facts"
    />
  </div>
</template>
