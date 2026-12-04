<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { taskQuery } from '~/utils/queries/tasks/tasks'
import { hasTrpcErrorCode } from '~/utils/errors'

/*
 * Frame of a task's pages (./[taskid]/): loads the task, and shows its title, toolbar and tabs above
 * whichever tab is open. The tabs receive the loaded task as a prop.
 */

definePageMeta({
  layout: 'private'
})

const route = useRoute()
const taskSlug = computed(() => {
  const value = route.params.taskid
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
})

// Fetched in the browser only: a query that fails during server rendering (e.g. NOT_FOUND) turns
// the whole page into a 500, and its error cannot be serialised into the payload either.
const { state: taskState } = useQuery(() => ({
  ...taskQuery(taskSlug.value),
  enabled: import.meta.client
}))

// Keep showing cached data while a background refetch runs or after one fails.
const task = computed(() => taskState.value.data)

// A private task the user may not read is reported as not found, so its existence is not revealed.
const isNotFound = computed(() => hasTrpcErrorCode(taskState.value.error, 'NOT_FOUND'))

useHead(() => ({
  title: `${task.value?.title ?? 'Task'} — NGI Firn`
}))
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-8 lg:px-8 sm:px-6">
    <NButton
      btn="ghost-gray"
      leading="i-lucide-arrow-left"
      size="sm"
      label="Back to your tasks"
      to="/tasks/own"
    />
    <PageTitle
      :title="task?.title ?? 'Task'"
      description="Lab task"
    />

    <!-- A task that is gone must not linger on screen, even when it is still cached. -->
    <NAlert
      v-if="isNotFound"
      alert="border-warning"
      title="Task not found"
      description="This task does not exist, or you do not have access to it."
      icon="i-lucide-search-x"
    />
    <NAlert
      v-else-if="!task && taskState.status === 'error'"
      alert="border-error"
      title="Could not load the task"
      :description="taskState.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <NAlert
      v-else-if="!task"
      alert="border-gray"
      title="Loading task..."
      description="Fetching the task details."
      icon="i-lucide-loader-2"
    />

    <div
      v-else
      class="mt-6 space-y-6"
    >
      <TaskToolbar :task="task" />
      <TaskTabs />
      <NuxtPage :task="task" />
    </div>
  </main>
</template>
