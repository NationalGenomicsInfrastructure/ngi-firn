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
  directMatches,
  projectLookup,
  loadMoreInventory,
  reset
} = useInventorySearch('inventory')

const hasDirectMatches = computed(() => (directMatches.value?.hits.length ?? 0) > 0)
const showEmptyState = computed(() => hasQuery.value && !isLoading.value && !isError.value && results.value && !hasDirectMatches.value)
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Search"
      description="Search the inventory — rooms, equipment, containers and items — by name, barcode, lot number, location or linked project."
    />

    <InventorySearchFilters
      v-model:query="queryInput"
      v-model:kinds="kinds"
      v-model:statuses="statuses"
      placeholder="Search by name, barcode, lot number, project, location…"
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
        description="Start typing to search across the entire inventory"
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
        :description="`No results for '${results?.query ?? ''}'. Try a different term or clear the filters`"
        icon="i-lucide-search-x"
      />

      <!-- Results -->
      <div
        v-else-if="hasDirectMatches"
        class="space-y-10"
      >
        <!-- Inventory whose own text matched, grouped by project -->
        <section v-if="hasDirectMatches">
          <PageSectionHeading
            title="Matching inventory"
            variant="section"
            icon="i-lucide-package-search"
            class="mb-4"
          >
            <template #badge>
              <NBadge
                badge="soft-gray"
                :label="`${directMatches?.total ?? 0}${directMatches?.totalIsEstimated ? '+' : ''}`"
                size="xs"
              />
            </template>
          </PageSectionHeading>
          <InventorySearchDirectMatches
            v-if="directMatches"
            :page="directMatches"
            :project-lookup="projectLookup"
          />
          <div
            v-if="directMatches?.hasMore"
            class="mt-4 flex justify-center"
          >
            <NButton
              btn="soft-gray"
              size="sm"
              :loading="isLoading"
              label="Load more inventory"
              leading="i-lucide-chevron-down"
              @click="loadMoreInventory()"
            />
          </div>
        </section>
      </div>
    </div>
  </main>
</template>
