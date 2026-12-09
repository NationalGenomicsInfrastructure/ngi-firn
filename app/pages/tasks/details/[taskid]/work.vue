<script setup lang="ts">
import type { DisplayTask } from '~~/types/productivity'

const props = defineProps<{
  task: DisplayTask
}>()

// Only for the checklist numbers the work refers to.
const { state: stepsState } = useTaskSteps(() => props.task.slug)
const steps = computed(() => stepsState.value.data)
</script>

<template>
  <NAlert
    v-if="stepsState.status === 'error' && !stepsState.data"
    alert="border-error"
    title="Could not load the steps"
    :description="stepsState.error.message || 'Something went wrong. Please try again.'"
    icon="i-lucide-alert-circle"
  />
  <div
    v-else
    class="mb-6"
  >
    <TaskStepsSummary
      v-if="steps?.length"
      :steps="steps"
      class="mb-6"
    />
    <TaskActivationList
      v-if="stepsState.data"
      :task="task"
      :steps="stepsState.data"
    />
  </div>
</template>
