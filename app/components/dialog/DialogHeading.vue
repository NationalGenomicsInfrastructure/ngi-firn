<script setup lang="ts">
/*
 * Header of a dialog: the `CardHeading` look (icon, title, description). Put it in the `#header`
 * slot of `NDialog`, which already wraps it in the dialog header. The dialog still needs a title
 * and description for assistive technology, so the visible heading is hidden from it and screen
 * readers get the visually hidden `NDialogTitle`/`NDialogDescription`.
 */
defineProps<{
  title: string
  icon: string
  description?: string
}>()
</script>

<template>
  <NDialogTitle class="sr-only">
    {{ title }}
  </NDialogTitle>
  <NDialogDescription class="sr-only">
    {{ description ?? title }}
  </NDialogDescription>
  <CardHeading
    :title="title"
    :icon="icon"
    :description="description"
    aria-hidden="true"
  />
</template>
