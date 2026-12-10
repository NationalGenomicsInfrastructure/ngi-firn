<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { newestProjectsQuery } from '~/utils/queries/projects'
import { formatDate } from '~/utils/dates/formatting'

const { state } = useQuery(newestProjectsQuery(5))

const projects = computed(() => state.value.data?.available ? state.value.data.items : [])
</script>

<template>
  <section class="min-w-0 rounded-md border border-muted">
    <h2 class="flex items-center gap-2 border-b border-muted bg-muted/40 px-4 py-2 font-semibold text-primary">
      <NIcon name="i-lucide-folder-plus" />
      New projects
    </h2>

    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load projects"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
      class="m-3"
    />
    <p
      v-else-if="!state.data"
      class="p-4 text-center text-sm text-muted"
    >
      Loading projects...
    </p>
    <p
      v-else-if="!projects.length"
      class="p-4 text-center text-sm text-muted"
    >
      {{ state.data.available ? 'No projects found' : 'The projects database is not available' }}
    </p>
    <ul
      v-else
      class="divide-y divide-muted"
    >
      <li
        v-for="project in projects"
        :key="project.project_id"
      >
        <NLink
          :to="`/projects/details/${encodeURIComponent(project.project_id)}`"
          class="block px-4 py-2 transition-colors hover:bg-muted/30"
        >
          <span class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-semibold break-all text-primary-700 dark:text-primary-300">
              {{ project.project_name || project.project_id }}
            </span>
            <NBadge
              badge="outline"
              :label="project.project_id"
            />
          </span>
          <span class="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
            <span v-if="project.open_date">opened {{ formatDate(project.open_date, { time: false }) }}</span>
            <span v-if="project.application">{{ project.application }}</span>
          </span>
        </NLink>
      </li>
    </ul>
  </section>
</template>
