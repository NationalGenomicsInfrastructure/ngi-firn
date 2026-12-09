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

const isLoading = computed(() => itemsStatus.value === 'loading')
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Incoming items"
      description="New items that await processing"
    />

    <div class="mt-4">
      <TableItemsOverview
        :items="incomingItems"
        :loading="isLoading"
      />
    </div>
  </main>
</template>
