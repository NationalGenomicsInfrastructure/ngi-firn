<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { DisplayTask, DisplayTaskStep } from '~~/types/productivity'
import { taskActivationsQuery } from '~/utils/queries/tasks/activations'
import { stepNumbers } from '~/utils/tasks/steps'

/* The activated work of a task, unfinished first, then newest first. */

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
  <section class="min-w-0 space-y-4">
    <PageSectionHeading
      :title="activations.length ? `${activations.length} ${activations.length === 1 ? 'person is working on this task' : 'people are working on this task'}` : `No progress on this task yet`"
      variant="anchor"
      icon="i-lucide-users"
      class="mt-8 mb-4"
    />
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load the activated work"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <p
      v-else-if="!state.data"
      class="text-sm text-muted"
    >
      Loading activated work...
    </p>
    <NAlert
      v-else-if="!activations.length"
      alert="border-gray"
      title="Nothing activated yet"
      description="Activate planned steps to carry them out. Their progress and recording then appear here."
      icon="i-lucide-clipboard-check"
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
