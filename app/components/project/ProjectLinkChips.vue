<script setup lang="ts">
import type { SerializedEntityRef } from '~~/types/inventory'

/* The projects an inventory entity is linked to, each a link to the project. */
defineProps<{
  projects: SerializedEntityRef[]
}>()
</script>

<template>
  <div
    v-if="projects.length"
    class="flex flex-wrap items-center gap-2"
  >
    <span :class="UI_LABEL_STYLE">Projects</span>
    <NButton
      v-for="project in projects"
      :key="project.slug"
      btn="soft-primary hover:outline-primary"
      size="xs"
      class="rounded-full"
      :label="`${project.slug} · ${project.name}`"
      :to="`/projects/details/${encodeURIComponent(project.slug)}`"
    />
  </div>
</template>
