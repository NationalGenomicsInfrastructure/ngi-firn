<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { DisplayTask } from '~~/types/productivity'
import { tasksQuery } from '~/utils/queries/tasks/tasks'
import { TASK_MAX_PAGE_SIZE } from '~~/schemas/tasks/common'

definePageMeta({
  layout: 'private'
})

const { state, asyncStatus } = useQuery(tasksQuery({ limit: TASK_MAX_PAGE_SIZE, status: ['completed', 'cancelled'] }))

// Closed tasks the user owned or was responsible for; their owner deletes them from the task's page.
const ownClosed = computed(() => {
  if (state.value.status !== 'success') return []
  return state.value.data.tasks.filter(task => task.viewerRole === 'owner' || task.viewerRole === 'responsible')
})

/* Newest first by the given timestamp (ISO strings compare chronologically). */
function closedOnes(status: 'completed' | 'cancelled', at: (task: DisplayTask) => string | null) {
  return ownClosed.value
    .filter(task => task.status === status)
    .sort((a, b) => (at(b) ?? '').localeCompare(at(a) ?? ''))
}

const completed = computed(() => closedOnes('completed', task => task.completedAt))
const cancelled = computed(() => closedOnes('cancelled', task => task.cancelledAt))
const isLoading = computed(() => asyncStatus.value === 'loading')
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Task archive"
      description="Finished tasks you own or were responsible for, newest first. Delete a task from its page once it is no longer needed."
    />
    <div class="mb-6 flex justify-end">
      <NButton
        leading="i-lucide-app-window-plus"
        btn="soft-primary hover:outline-primary"
        size="sm"
        label="Create a new task"
        to="/tasks/create"
      />
    </div>
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load tasks"
      :description="state.error != null ? String(state.error) : 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <div
      v-else
      class="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start"
    >
      <TableTasks
        title="Completed"
        description="By completion date"
        icon="i-lucide-circle-check"
        empty-text="No completed tasks"
        :tasks="completed"
        :loading="isLoading"
      />
      <TableTasks
        title="Cancelled"
        description="By cancellation date"
        icon="i-lucide-ban"
        empty-text="No cancelled tasks"
        :tasks="cancelled"
        :loading="isLoading"
      />
    </div>
  </main>
</template>
