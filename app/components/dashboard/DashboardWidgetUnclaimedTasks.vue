<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { taskPoolQuery } from '~/utils/queries/tasks/tasks'

const { state, asyncStatus } = useQuery(taskPoolQuery({ limit: 5 }))
</script>

<template>
  <section class="min-w-0 space-y-2">
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load unclaimed tasks"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <template v-else>
      <TableTasks
        title="Unclaimed tasks"
        icon="i-lucide-hand"
        :tasks="state.data?.tasks ?? []"
        :loading="asyncStatus === 'loading'"
        empty-text="Nothing waiting to be claimed"
      />
      <div class="flex justify-end">
        <NButton
          btn="ghost-gray"
          size="sm"
          trailing="i-lucide-arrow-right"
          :label="state.data ? `All unclaimed tasks (${state.data.total})` : 'All unclaimed tasks'"
          to="/tasks/unclaimed"
        />
      </div>
    </template>
  </section>
</template>
