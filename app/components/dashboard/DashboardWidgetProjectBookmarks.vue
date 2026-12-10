<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { projectBookmarksQuery } from '~/utils/queries/projects'

const { state, asyncStatus } = useQuery(projectBookmarksQuery)
</script>

<template>
  <section class="min-w-0">
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load bookmarks"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <TableProjectBookmarks
      v-else
      :bookmarks="state.data ?? []"
      :loading="asyncStatus === 'loading'"
    />
  </section>
</template>
