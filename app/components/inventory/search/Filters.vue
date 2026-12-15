<script setup lang="ts">
import { getContainerStatusMeta } from '~/utils/inventory/container'
import { getSearchKindMeta, SEARCH_KIND_FILTER_ORDER } from '~/utils/inventory/search'
import { inventoryStatusSchema, type InventoryStatusType } from '~~/schemas/inventory/metadata'
import type { SearchEntityKind } from '~~/types/search'

/* Search box plus entity-kind and status filter chips, shared by the inventory and project-centred search pages. */
defineProps<{ placeholder: string }>()
const emit = defineEmits<{ reset: [] }>()

const queryInput = defineModel<string>('query', { required: true })
const kinds = defineModel<SearchEntityKind[]>('kinds', { required: true })
const statuses = defineModel<InventoryStatusType[]>('statuses', { required: true })

const STATUS_FILTER_ORDER = inventoryStatusSchema.options as readonly InventoryStatusType[]

const hasActiveFilters = computed(() => kinds.value.length > 0 || statuses.value.length > 0)

function toggleKind(kind: SearchEntityKind) {
  kinds.value = kinds.value.includes(kind) ? kinds.value.filter(k => k !== kind) : [...kinds.value, kind]
}

function toggleStatus(status: InventoryStatusType) {
  statuses.value = statuses.value.includes(status) ? statuses.value.filter(s => s !== status) : [...statuses.value, status]
}

function clearFilters() {
  kinds.value = []
  statuses.value = []
}
</script>

<template>
  <FilterBar label="Search filters">
    <template #primary>
      <NInput
        :model-value="queryInput"
        :placeholder="placeholder"
        leading="i-lucide-search"
        input="~"
        size="lg"
        :aria-label="placeholder"
        class="flex-1 text-lg"
        :una="{ inputWrapper: 'w-full', input: 'h-14 bg-transparent text-lg ring-0 focus-visible:ring-0 shadow-none' }"
        @update:model-value="queryInput = ($event as string) ?? ''"
      >
        <template
          v-if="queryInput"
          #trailing
        >
          <NButton
            label="i-lucide-x"
            icon
            btn="ghost-gray"
            size="sm"
            aria-label="Clear search"
            @click="emit('reset')"
          />
        </template>
      </NInput>
    </template>

    <div class="flex flex-wrap items-center gap-x-7 gap-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <FilterLabel class="mr-1">
          Type
        </FilterLabel>
        <NButton
          v-for="kind in SEARCH_KIND_FILTER_ORDER"
          :key="kind"
          size="xs"
          class="rounded-full"
          :btn="kinds.includes(kind) ? 'solid-primary' : 'outline-gray'"
          :leading="getSearchKindMeta(kind).icon"
          :label="getSearchKindMeta(kind).label"
          :aria-pressed="kinds.includes(kind)"
          @click="toggleKind(kind)"
        />
      </div>
      <div
        class="hidden h-5 w-px bg-border sm:block"
        aria-hidden="true"
      />
      <div class="flex flex-wrap items-center gap-2">
        <FilterLabel class="mr-1">
          Status
        </FilterLabel>
        <NButton
          v-for="status in STATUS_FILTER_ORDER"
          :key="status"
          size="xs"
          class="rounded-full"
          :btn="statuses.includes(status) ? 'solid-primary' : 'outline-gray'"
          :leading="getContainerStatusMeta(status).icon"
          :label="getContainerStatusMeta(status).label"
          :aria-pressed="statuses.includes(status)"
          @click="toggleStatus(status)"
        />
      </div>
      <!-- Always rendered (just hidden) so toggling a filter never changes the bar's height. -->
      <NButton
        class="ml-auto"
        :class="{ invisible: !hasActiveFilters }"
        :disabled="!hasActiveFilters"
        :aria-hidden="!hasActiveFilters"
        :tabindex="hasActiveFilters ? 0 : -1"
        btn="link-primary"
        size="xs"
        label="Clear filters"
        @click="clearFilters"
      />
    </div>
  </FilterBar>
</template>
