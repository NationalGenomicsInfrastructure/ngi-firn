<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { myUrgentTasksQuery } from '~/utils/queries/tasks/tasks'

const { state, asyncStatus } = useQuery(myUrgentTasksQuery({ limit: 5 }))
</script>

<template>
  <section class="min-w-0 space-y-2">
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load your urgent tasks"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <template v-else>
      <TableTasks
        title="My urgent tasks"
        icon="i-lucide-flame"
        :tasks="state.data?.tasks ?? []"
        :loading="asyncStatus === 'loading'"
        empty-text="Nothing urgent right now"
      />
      <div class="flex justify-end">
        <NButton
          btn="ghost-gray"
          size="sm"
          trailing="i-lucide-arrow-right"
          :label="state.data && state.data.total > state.data.tasks.length ? `All my tasks (${state.data.total} urgent)` : 'All my tasks'"
          to="/tasks"
        />
      </div>
    </template>
  </section>
</template>
