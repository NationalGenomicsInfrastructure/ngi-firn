<script setup lang="ts">
/*
 * Header of a drawer: the `CardHeading` look (icon, title, description) inside `NDrawerHeader`.
 * The drawer still needs a title and description for assistive technology, so the visible heading
 * is hidden from it and screen readers get the visually hidden `NDrawerTitle`/`NDrawerDescription`.
 * Controls that belong to the header (switches, filters) go into the default slot.
 */
defineProps<{
  title: string
  icon: string
  description?: string
}>()
</script>

<template>
  <NDrawerHeader>
    <NDrawerTitle class="sr-only">
      {{ title }}
    </NDrawerTitle>
    <NDrawerDescription class="sr-only">
      {{ description ?? title }}
    </NDrawerDescription>
    <CardHeading
      :title="title"
      :icon="icon"
      :description="description"
      aria-hidden="true"
    >
      <template
        v-if="$slots.aside"
        #aside
      >
        <slot name="aside" />
      </template>
    </CardHeading>
    <slot />
  </NDrawerHeader>
</template>
