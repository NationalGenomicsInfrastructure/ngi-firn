<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { DisplayTask, DisplayTaskStep } from '~~/types/productivity'
import { taskActivationsQuery } from '~/utils/queries/tasks/activations'
import { stepNumbers } from '~/utils/tasks/steps'

/* The activated work of a task, unfinished first, then newest first. Hidden while there is none. */

const props = defineProps<{
  task: DisplayTask
  steps: DisplayTaskStep[]
}>()

const { state } = useQuery(() => ({
  ...taskActivationsQuery(props.task.slug),
  enabled: import.meta.client
}))

const isClosed = (activationState: string) => activationState === 'finished' || activationState === 'cancelled'

const activations = computed(() => [...state.value.data ?? []].sort((a, b) =>
  Number(isClosed(a.state)) - Number(isClosed(b.state)) || b.createdAt.localeCompare(a.createdAt)
))
const numbers = computed(() => stepNumbers(props.steps))
</script>

<template>
  <section
    v-if="activations.length || state.status === 'error'"
    class="space-y-4"
  >
    <PageSectionHeading
      title="Activated work"
      :meta="activations.length ? `${activations.length}` : undefined"
    />
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load the activated work"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <CardTaskActivation
      v-for="activation in activations"
      :key="activation.activationId"
      :task="task"
      :activation="activation"
      :numbers="numbers"
    />
  </section>
</template>
