<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { FirnProjectBookmark } from '~~/types/projects-firn'
import { projectBookmarksQuery } from '~/utils/queries/projects'
import { projectNameFragments } from '~/utils/projects/name'

const PAGE_SIZE = 5

const { state } = useQuery(projectBookmarksQuery)

const bookmarks = computed(() => (state.value.data ?? []).map(bookmark => ({
  ...bookmark,
  projectNameFragments: projectNameFragments(bookmark.projectName)
})))

const page = ref(1)
const pageCount = computed(() => Math.max(1, Math.ceil(bookmarks.value.length / PAGE_SIZE)))
// Removing the last bookmark of the last page must not leave an empty page behind
watch(pageCount, (count) => {
  if (page.value > count) page.value = count
})
const visibleBookmarks = computed(() => bookmarks.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))

type BookmarkDetailField = {
  label: string
  value: string
  icon: string
}

function detailsUrl(projectId: string) {
  return `/projects/details/${projectId}`
}

function getDetailFields(bookmark: FirnProjectBookmark): BookmarkDetailField[] {
  const fieldDefs: Array<{
    label: string
    key: keyof FirnProjectBookmark
    icon: string
    format?: (value: unknown) => string
  }> = [
    { label: 'Application', key: 'application', icon: 'i-lucide-microscope' },
    { label: 'Affiliation', key: 'affiliation', icon: 'i-lucide-building-2' },
    { label: 'Samples', key: 'noOfSamples', icon: 'i-lucide-test-tubes', format: v => String(v) },
    { label: 'Note', key: 'note', icon: 'i-lucide-message-square' }
  ]

  return fieldDefs
    .filter((f) => {
      const value = bookmark[f.key]
      return value != null && String(value).trim() !== ''
    })
    .map(f => ({
      label: f.label,
      value: f.format ? f.format(bookmark[f.key]) : String(bookmark[f.key]),
      icon: f.icon
    }))
}
</script>

<template>
  <DashboardWidgetFrame
    title="Your bookmarked projects"
    icon="i-lucide-star"
    :count="state.data?.length"
  >
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load bookmarks"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
      class="m-3"
    />
    <p
      v-else-if="!state.data"
      class="p-4 text-center text-sm text-muted"
    >
      Loading bookmarks...
    </p>
    <p
      v-else-if="!bookmarks.length"
      class="p-4 text-center text-sm text-muted"
    >
      No bookmarked projects
    </p>
    <ul
      v-else
      class="divide-y divide-muted"
    >
      <li
        v-for="bookmark in visibleBookmarks"
        :key="bookmark.projectId"
      >
        <NLink
          :to="detailsUrl(bookmark.projectId)"
          class="block px-4 py-2 transition-colors hover:bg-muted/30"
        >
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
            <NIcon
              name="i-radix-icons-star-filled"
              class="shrink-0 text-primary-700 dark:text-primary-400"
            />
            <span
              v-if="bookmark.projectNameFragments?.length"
              class="inline-flex flex-wrap items-baseline gap-x-0.5 text-sm font-semibold"
            >
              <span class="prose prose-primary">{{ bookmark.projectNameFragments[0] }}</span>
              <span v-if="bookmark.projectNameFragments[1]">{{ bookmark.projectNameFragments[1] }}&nbsp;</span>
              <template v-if="bookmark.projectNameFragments[2]">
                <span class="prose-sm tabular-nums text-primary-300 dark:text-primary-200">{{ bookmark.projectNameFragments[2] }}</span>
              </template> /
              <template v-if="bookmark.projectNameFragments[3]">
                <span class="prose-sm tabular-nums text-primary-300 dark:text-primary-200">{{ bookmark.projectNameFragments[3] }}</span>
              </template>
            </span>
            <span
              v-else
              class="text-sm font-semibold text-primary-700 dark:text-primary-400"
            >
              {{ bookmark.projectId }}
            </span>
            <NBadge
              badge="outline"
              :label="bookmark.projectId"
            />
            <NBadge
              v-if="bookmark.priority"
              :badge="bookmark.priority === 'High'
                ? 'solid-error'
                : bookmark.priority === 'Standard'
                  ? 'solid-success'
                  : 'solid-gray'"
              :label="`Priority: ${bookmark.priority}`"
            />
          </div>

          <div
            v-if="getDetailFields(bookmark).length"
            class="grid grid-cols-3 sm:grid-cols-5 gap-x-3 gap-y-1 text-xs w-full mt-2 text-muted"
          >
            <div
              v-for="field in getDetailFields(bookmark)"
              :key="field.label"
              class="min-w-0"
            >
              <div class="flex items-center gap-1.5 mb-0.5">
                <NIcon
                  :name="field.icon"
                  class="text-primary-400 dark:text-primary-600 text-xs"
                />
                <span class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium">{{ field.label }}</span>
              </div>
              <p class="font-medium pl-5 break-words">
                {{ field.value }}
              </p>
            </div>
          </div>
        </NLink>
      </li>
    </ul>

    <div
      v-if="bookmarks.length > PAGE_SIZE"
      class="flex flex-wrap items-center justify-between gap-4 border-t border-muted px-4 py-2"
    >
      <span class="text-sm font-medium">Page {{ page }} of {{ pageCount }}</span>
      <NPagination
        :page="page"
        :total="bookmarks.length"
        :items-per-page="PAGE_SIZE"
        show-edges
        @update:page="page = $event"
      />
    </div>
  </DashboardWidgetFrame>
</template>
