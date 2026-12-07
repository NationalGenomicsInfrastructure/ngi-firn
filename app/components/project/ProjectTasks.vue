<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { tasksByProjectQuery } from '~/utils/queries/tasks/tasks'

/*
 * The unfinished tasks linked to a project that the current user may see, grouped like the task
 * overview. Closed tasks are on the archive page.
 */
const props = defineProps<{
  projectId: string
}>()

const { state, asyncStatus } = useQuery(() => ({
  ...tasksByProjectQuery({ projectId: props.projectId, status: ['draft', 'open'] }),
  enabled: import.meta.client
}))

const isLoading = computed(() => asyncStatus.value === 'loading')
const tasks = computed(() => state.value.status === 'success' ? state.value.data.tasks : [])
const total = computed(() => state.value.status === 'success' ? state.value.data.total : 0)
const isEmpty = computed(() => state.value.status === 'success' && tasks.value.length === 0)
</script>

<template>
  <div class="mt-6 space-y-4">
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Error loading tasks"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <NAlert
      v-else-if="isLoading && state.status !== 'success'"
      alert="border-gray"
      title="Loading tasks..."
      description="Fetching tasks linked to this project."
      icon="i-lucide-loader-2"
    />
    <NAlert
      v-else-if="isEmpty"
      alert="border-gray"
      title="No tasks linked"
      description="No task you can see is linked to this project yet. Link a project when creating a task, or from a task's Details tab."
      icon="i-lucide-list-checks"
    />
    <template v-else>
      <p
        v-if="total > tasks.length"
        class="text-sm text-muted"
      >
        Showing {{ tasks.length }} of {{ total }} tasks.
      </p>
      <TaskArray
        :tasks="tasks"
        :loading="isLoading"
      />
    </template>
  </div>
</template>
