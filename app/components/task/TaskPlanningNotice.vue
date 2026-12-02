<script setup lang="ts">
import { useIsPlanning } from '~/composables/usePlanningSession'

/* Tells at the top of a form that it cannot be submitted while this tab plans a task. */
const isPlanning = useIsPlanning()
</script>

<template>
  <NAlert
    v-if="isPlanning"
    alert="border-warning"
    title="Not available while planning"
    description="Rooms and equipment cannot be part of a task. Finish planning to create one."
    icon="i-lucide-clipboard-pen"
  />
</template>
