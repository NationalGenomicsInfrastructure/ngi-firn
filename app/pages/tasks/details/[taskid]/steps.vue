<script setup lang="ts">
import type { DisplayTask } from '~~/types/productivity'

const props = defineProps<{
  task: DisplayTask
}>()

const { state: stepsState, asyncStatus: stepsStatus } = useTaskSteps(() => props.task.slug)

// Keep showing cached data while a background refetch runs or after one fails.
const steps = computed(() => stepsState.value.data)
</script>

<template>
  <section class="min-w-0 space-y-4">
    <PageSectionHeading
      :title="steps ? `${steps.length} ${steps.length === 1 ? 'step' : 'steps'} are planned` : `Plan steps for this task`"
      variant="anchor"
      icon="i-lucide-list-ordered"
      class="mt-8 mb-4"
    />
    <NAlert
      v-if="stepsState.status === 'error'"
      alert="border-error"
      title="Could not load the steps"
      :description="stepsState.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <div
      v-if="task.actions.planSteps && steps"
      class="flex flex-wrap items-center gap-2 justify-end"
    >
      <ButtonTaskPlanInInventory :task="task" />
      <DialogTaskStep
        :task-slug="task.slug"
        :steps="steps"
      />
    </div>
    <TableTaskSteps
      v-if="steps || stepsStatus === 'loading'"
      :task-slug="task.slug"
      :can-plan="!!task.actions.planSteps"
      :steps="steps ?? []"
      :loading="!steps"
    />
  </section>
</template>
