<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import { allItemsQuery } from '~/utils/queries/inventory/items'

definePageMeta({
  layout: 'private'
})

const { state: itemsState, asyncStatus: itemsStatus } = useQueryColada(allItemsQuery)

const expiredItems = computed(() =>
  itemsState.value.status === 'success' ? itemsState.value.data.filter(item => item.status === 'expired') : []
)

const { hideAssigned, visibleItems, hidableCount, isReady: filterReady } = useUnassignedItemFilter(expiredItems, ['dispose', 'consign'])

const isLoading = computed(() => itemsStatus.value === 'loading')
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Expired items"
      description="Items ready for disposal or consignment to the user"
    />

    <div class="mt-4 flex flex-wrap items-center gap-3 justify-between">
      <DrawerExpiryReview />
      <div class="flex items-center gap-3">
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
      </div>
    </div>

    <div class="mt-4">
      <TableItemsOverview
        :items="visibleItems"
        :loading="isLoading"
      />
    </div>
  </main>
</template>
