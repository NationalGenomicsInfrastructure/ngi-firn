<script setup lang="ts">
import type { DisplayTask } from '~~/types/productivity'

const props = defineProps<{
  task: DisplayTask
}>()

// Only for the checklist numbers the work refers to.
const { state: stepsState } = useTaskSteps(() => props.task.slug)
</script>

<template>
  <NAlert
    v-if="stepsState.status === 'error' && !stepsState.data"
    alert="border-error"
    title="Could not load the steps"
    :description="stepsState.error.message || 'Something went wrong. Please try again.'"
    icon="i-lucide-alert-circle"
  />
  <TaskActivationList
    v-else-if="stepsState.data"
    :task="task"
    :steps="stepsState.data"
  />
</template>
