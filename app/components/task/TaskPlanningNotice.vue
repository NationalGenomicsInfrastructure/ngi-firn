<script setup lang="ts">
import { useMounted } from '@vueuse/core'
import { useStoredPlanningSession } from '~/composables/usePlanningSession'

/* Tells at the top of a form that it cannot be submitted while this tab plans a task. */
const session = useStoredPlanningSession()
const isMounted = useMounted()
</script>

<template>
  <NAlert
    v-if="isMounted && session"
    alert="border-warning"
    title="Not available while planning"
    description="Rooms and equipment cannot be part of a task. Finish planning to create one."
    icon="i-lucide-clipboard-pen"
  />
</template>
