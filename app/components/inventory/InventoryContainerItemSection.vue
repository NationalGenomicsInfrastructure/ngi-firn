<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import type { DisplayContainer } from '~~/types/inventory'
import type { CreateItemFormValues } from '~~/schemas/inventory/items'
import { itemsByParentQuery } from '~/utils/queries/inventory/items'

const props = withDefaults(defineProps<{
  container: DisplayContainer
  /* Prefill and tab for the add page, which asks what is to be stored before where. */
  initialValues?: Partial<CreateItemFormValues>
  initialCount?: number
  defaultTab?: 'list' | 'add'
}>(), { defaultTab: 'list' })

const { state, asyncStatus } = useQueryColada(() => itemsByParentQuery(props.container.slug))

const items = computed(() => state.value.status === 'success' ? state.value.data : [])
const isLoading = computed(() => asyncStatus.value === 'loading')
const errorMessage = computed(() =>
  state.value.status === 'error'
    ? state.value.error?.message ?? 'Something went wrong while loading items.'
    : undefined
)
</script>

<template>
  <PageSectionHeading
    title="Items in this container"
    variant="anchor"
    icon="i-lucide-test-tube"
    :count="state.status === 'success' ? items.length : undefined"
    class="mt-8 mb-4"
  />
  <NTabs :default-value="defaultTab">
    <NTabsList class="mx-auto">
      <NTabsTrigger value="list">
        <NIcon name="i-lucide-list" />
        List items
      </NTabsTrigger>
      <NTabsTrigger value="add">
        <NIcon name="i-lucide-plus" />
        Add item
      </NTabsTrigger>
    </NTabsList>

    <NTabsContent
      value="list"
      class="mt-4"
    >
      <NAlert
        v-if="isLoading"
        alert="border-gray"
        title="Loading items..."
        description="Fetching items stored in this container."
        icon="i-lucide-loader-2"
      />
      <NAlert
        v-else-if="errorMessage"
        alert="border-error"
        title="Error loading items"
        :description="errorMessage"
        icon="i-lucide-alert-circle"
      />
      <NAlert
        v-else-if="items.length === 0"
        alert="border-warning"
        title="No items registered"
        description="This container has no items yet."
        icon="i-lucide-package-open"
      />
      <TableItemsOverview
        v-else
        :items="items"
        :loading="isLoading"
        drag-source
      />
    </NTabsContent>

    <NTabsContent
      value="add"
      class="mt-4"
    >
      <StepperInventoryItemAdd
        :parent-slug="container.slug"
        parent-kind="container"
        :initial-values="initialValues"
        :initial-count="initialCount"
      />
    </NTabsContent>
  </NTabs>
</template>
