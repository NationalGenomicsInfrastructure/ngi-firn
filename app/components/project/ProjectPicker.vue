<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { projectBookmarksQuery } from '~/utils/queries/projects'

/*
 * Pick one project from the bookmarks or the projects search. Shared by the dialogs that link
 * inventory or tasks to a project. The search stays idle while `enabled` is false, and going
 * disabled (e.g. the dialog closes) clears the query, the selection and the tab choice.
 */

export interface ProjectPickerSelection {
  projectId: string
  projectName: string | null
}

const props = withDefaults(defineProps<{
  enabled?: boolean
  /* Projects that are linked already; they are marked in the lists. */
  linkedIds?: string[]
}>(), {
  enabled: true,
  linkedIds: () => []
})

const selected = defineModel<ProjectPickerSelection | null>({ default: null })

// Fixed height keeps the dialog (and the tab bar) from jumping when switching tabs.
const TAB_CONTENT_STYLE = 'pt-4 h-[28rem] max-h-[55vh] overflow-y-auto'

const {
  queryInput,
  isLoading,
  isError,
  error,
  responseData,
  results,
  isDegraded,
  canShowMore,
  showMore,
  reset
} = useProjectSearch({ enabled: () => props.enabled })

const { state: bookmarksState } = useQuery(projectBookmarksQuery)
const bookmarks = computed(() =>
  bookmarksState.value.status === 'success' ? bookmarksState.value.data : []
)

const preferredTab = ref<'bookmarks' | 'search'>('bookmarks')
// Without bookmarks there is only the search.
const activeTab = computed({
  get: () => bookmarks.value.length > 0 ? preferredTab.value : 'search',
  set: (tab: string) => { preferredTab.value = tab as 'bookmarks' | 'search' }
})

const projects = computed(() => results.value?.items ?? [])
const linked = computed(() => new Set(props.linkedIds))
const selectedId = computed(() => selected.value?.projectId ?? null)

// A new result set can no longer contain the previous selection, unless it is a bookmark.
watch(projects, (list) => {
  const id = selectedId.value
  if (
    id
    && !list.some(project => project.project_id === id)
    && !bookmarks.value.some(bookmark => bookmark.projectId === id)
  ) {
    selected.value = null
  }
})

watch(() => props.enabled, (enabled) => {
  if (enabled) return
  selected.value = null
  preferredTab.value = 'bookmarks'
  reset()
})

function select(projectId: string, projectName: string | null | undefined) {
  selected.value = { projectId, projectName: projectName ?? null }
}
</script>

<template>
  <NTabs v-model="activeTab">
    <NTabsList
      v-if="bookmarks.length > 0"
      class="mx-auto"
    >
      <NTabsTrigger value="bookmarks">
        <NIcon name="i-radix-icons-star-filled" />
        Bookmarks ({{ bookmarks.length }})
      </NTabsTrigger>
      <NTabsTrigger value="search">
        <NIcon name="i-lucide-search" />
        Search
      </NTabsTrigger>
    </NTabsList>
    <NTabsContent
      v-if="bookmarks.length > 0"
      value="bookmarks"
      :class="TAB_CONTENT_STYLE"
    >
      <ul
        class="divide-y divide-border rounded-md border border-border"
        role="radiogroup"
        aria-label="Bookmarked projects"
      >
        <li
          v-for="bookmark in bookmarks"
          :key="bookmark.projectId"
        >
          <button
            type="button"
            role="radio"
            :aria-checked="bookmark.projectId === selectedId"
            class="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50"
            :class="bookmark.projectId === selectedId ? 'bg-primary-50 dark:bg-primary-950' : ''"
            @click="select(bookmark.projectId, bookmark.projectName)"
          >
            <NIcon
              :name="bookmark.projectId === selectedId ? 'i-lucide-circle-dot' : 'i-lucide-circle'"
              class="shrink-0"
            />
            <span class="min-w-0 truncate">
              <span class="font-semibold">{{ bookmark.projectId }}</span>
              <span
                v-if="bookmark.projectName"
                class="text-muted"
              > · {{ bookmark.projectName }}</span>
            </span>
            <span
              v-if="linked.has(bookmark.projectId)"
              class="ml-auto shrink-0 text-xs text-muted"
            >Linked</span>
          </button>
        </li>
      </ul>
    </NTabsContent>
    <NTabsContent
      value="search"
      :class="[TAB_CONTENT_STYLE, 'space-y-4']"
    >
      <NInput
        :model-value="queryInput"
        placeholder="Project ID, name, application, people…"
        leading="i-lucide-search"
        aria-label="Search projects"
        @update:model-value="queryInput = ($event as string) ?? ''"
      />

      <p
        v-if="isDegraded"
        class="text-xs text-muted"
      >
        Search index unavailable: matching project ID prefixes and names only.
      </p>
      <NAlert
        v-if="isError"
        alert="border-error"
        title="Error loading projects"
        :description="error != null ? String(error) : 'Something went wrong. Please try again.'"
        icon="i-lucide-alert-circle"
      />
      <NAlert
        v-else-if="responseData && !responseData.available"
        alert="border-warning"
        title="Projects database is not available."
        description="Please try again later."
        icon="i-lucide-database-off"
      />
      <NAlert
        v-else-if="isLoading && !responseData"
        alert="border-gray"
        title="Loading projects..."
        icon="i-lucide-loader-2"
      />
      <template v-else-if="results">
        <p
          v-if="projects.length === 0"
          class="text-sm text-muted"
        >
          No projects match the search.
        </p>
        <ul
          v-else
          class="divide-y divide-border rounded-md border border-border"
          role="radiogroup"
          aria-label="Projects"
        >
          <li
            v-for="project in projects"
            :key="project.project_id"
          >
            <button
              type="button"
              role="radio"
              :aria-checked="project.project_id === selectedId"
              class="flex w-full items-start gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50"
              :class="project.project_id === selectedId ? 'bg-primary-50 dark:bg-primary-950' : ''"
              @click="select(project.project_id, project.project_name)"
            >
              <NIcon
                :name="project.project_id === selectedId ? 'i-lucide-circle-dot' : 'i-lucide-circle'"
                class="mt-0.5 shrink-0"
              />
              <span class="min-w-0">
                <span class="font-semibold">{{ project.project_id }}</span>
                <span class="text-muted"> · {{ project.project_name }}</span>
                <span class="block text-xs text-muted truncate">
                  {{ [project.application, project.status].filter(Boolean).join(' · ') }}
                </span>
              </span>
              <span
                v-if="linked.has(project.project_id)"
                class="ml-auto shrink-0 text-xs text-muted"
              >Linked</span>
            </button>
          </li>
        </ul>
        <div
          v-if="canShowMore"
          class="flex justify-center"
        >
          <NButton
            size="sm"
            btn="soft-primary"
            leading="i-lucide-chevrons-down"
            label="Show more"
            :loading="isLoading"
            @click="showMore()"
          />
        </div>
      </template>
    </NTabsContent>
  </NTabs>
</template>
