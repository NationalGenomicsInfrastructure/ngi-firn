<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { tasksQuery } from '~/utils/queries/tasks/tasks'
import { TASK_MAX_PAGE_SIZE } from '~~/schemas/tasks/common'

definePageMeta({
  layout: 'private'
})

// Filtered on the server, so closed tasks (listed on the archive page) never fill up the page.
const { state, asyncStatus } = useQuery(tasksQuery({ limit: TASK_MAX_PAGE_SIZE, status: ['draft', 'open'] }))

// The listing also returns public and view-only tasks; "own" means owned or assigned.
const tasks = computed(() => {
  if (state.value.status !== 'success') return []
  return state.value.data.tasks.filter(task => task.viewerRole === 'owner' || task.viewerRole === 'responsible')
})
const isLoading = computed(() => asyncStatus.value === 'loading')
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Your tasks"
      description="Tasks you own or are responsible for, sorted by priority."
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
    <TaskArray
      v-else
      :tasks="tasks"
      :loading="isLoading"
    />
  </main>
</template>
