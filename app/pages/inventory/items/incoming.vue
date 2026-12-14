<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import { allItemsQuery } from '~/utils/queries/inventory/items'

definePageMeta({
  layout: 'private'
})

const { state: itemsState, asyncStatus: itemsStatus } = useQueryColada(allItemsQuery)

const incomingItems = computed(() =>
  itemsState.value.status === 'success' ? itemsState.value.data.filter(item => item.status === 'awaiting_placement') : []
)

const { hideAssigned, visibleItems, hidableCount, isReady: filterReady } = useUnassignedItemFilter(incomingItems, ['place'])

const isLoading = computed(() => itemsStatus.value === 'loading')
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Incoming items"
      description="New items that await processing"
    />

    <div class="mt-4 flex items-center gap-3 justify-end">
      <NLabel
        for="hideAssigned"
        class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium"
      >
        Hide {{ hidableCount }} item{{ hidableCount === 1 ? '' : 's' }} already assigned to a task
      </NLabel>
      <NSwitch
        v-model="hideAssigned"
        :disabled="!filterReady"
      />
      <NButton
        leading="i-lucide-package-plus"
        btn="soft-primary hover:outline-primary"
        size="sm"
        label="Register new item"
        to="/inventory/items/add"
      />
    </div>

    <div class="mt-4">
      <TableItemsOverview
        :items="visibleItems"
        :loading="isLoading"
      />
    </div>
  </main>
</template>
