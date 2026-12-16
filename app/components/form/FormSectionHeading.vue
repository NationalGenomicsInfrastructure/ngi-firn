<script setup lang="ts">
/*
 * Heading of a group of fields inside a form or drawer: the small `CardHeading` with an optional
 * separator above it. Use it instead of hand-built icon + `h4` rows.
 */
defineProps<{
  title: string
  icon: string
  description?: string
  separator?: boolean
}>()
</script>

<template>
  <div>
    <NSeparator
      v-if="separator"
      class="mb-5"
    />
    <CardHeading
      :title="title"
      :icon="icon"
      :description="description"
      as="h3"
      size="sm"
    />
  </div>
</template>
