<script setup lang="ts">
definePageMeta({
  layout: 'private'
})

const {
  queryInput,
  kinds,
  statuses,
  hasQuery,
  isLoading,
  isError,
  error,
  results,
  freshness,
  projectGroups,
  loadMoreProjects,
  reset
} = useInventorySearch('projects')

const hasProjectGroups = computed(() => (projectGroups.value?.groups.length ?? 0) > 0)
const showEmptyState = computed(() => hasQuery.value && !isLoading.value && !isError.value && results.value && !hasProjectGroups.value)
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Inventory by project"
      description="Find projects and see which rooms, equipment, containers and items are linked to them."
    />

    <InventorySearchFilters
      v-model:query="queryInput"
      v-model:kinds="kinds"
      v-model:statuses="statuses"
      placeholder="Search projects by name, application, people…"
      @reset="reset()"
    />

    <SectionHeading
      title="Results"
      class="mt-12 mb-6"
    />

    <div>
      <InventorySearchStatusBanner :freshness="freshness" />

      <!-- Guidance before the first search -->
      <NAlert
        v-if="!hasQuery"
        alert="border-emerald"
        title="Ready to search"
        description="Start typing to find projects and their linked inventory"
        icon="i-lucide-search"
      />

      <NAlert
        v-else-if="isError"
        alert="border-error"
        title="Search failed"
        :description="`${error?.message ?? 'Search failed. Please try again.'}`"
        icon="i-lucide-alert-circle"
      />

      <!-- Loading (first page) -->
      <div
        v-else-if="isLoading && !results"
        class="flex items-center justify-center py-16 text-muted"
      >
        <NIcon
          name="i-lucide-loader-circle"
          class="animate-spin text-2xl"
        />
      </div>

      <!-- Empty -->
      <NAlert
        v-else-if="showEmptyState"
        alert="border-error"
        title="No results"
        :description="`No projects for '${results?.query ?? ''}'. Try a different term or clear the filters`"
        icon="i-lucide-search-x"
      />

      <!-- Results -->
      <div
        v-else-if="hasProjectGroups"
        class="space-y-10"
      >
        <!-- Projects whose metadata matched, each with their linked inventory -->
        <section v-if="hasProjectGroups">
          <PageSectionHeading
            title="Matching projects"
            variant="section"
            icon="i-lucide-folder-git-2"
            class="mb-4"
          >
            <template #badge>
              <NBadge
                badge="soft-gray"
                :label="String(projectGroups?.total ?? 0)"
                size="xs"
              />
            </template>
          </PageSectionHeading>
          <div class="space-y-4">
            <InventorySearchProjectGroupCard
              v-for="group in projectGroups?.groups"
              :key="group.project.projectId"
              :group="group"
              :kinds="kinds"
              :statuses="statuses"
            />
          </div>
          <div
            v-if="projectGroups?.hasMore"
            class="mt-4 flex justify-center"
          >
            <NButton
              btn="soft-gray"
              size="sm"
              :loading="isLoading"
              label="Load more projects"
              leading="i-lucide-chevron-down"
              @click="loadMoreProjects()"
            />
          </div>
        </section>
      </div>
    </div>
  </main>
</template>
