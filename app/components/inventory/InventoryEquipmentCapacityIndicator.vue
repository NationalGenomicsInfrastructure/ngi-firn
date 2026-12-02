<script setup lang="ts">
import {
  CONTAINER_TYPE_OPTIONS,
  CONTAINER_TYPE_LABELS,
  CONTAINER_TYPE_ICONS,
  resolveContainerTypeFromSelect
} from '~/utils/inventory/equipment'
import type { ContainerType } from '~~/schemas/inventory/container'
import type { DisplayStorageEquipment } from '~~/types/inventory'
import { ITEM_TYPE_ICONS, ITEM_TYPE_LABELS } from '~/utils/inventory/item'

const props = defineProps<{
  capacity: DisplayStorageEquipment['capacity']
  itemCapacity: DisplayStorageEquipment['itemCapacity']
}>()

interface CapacityDisplayRow {
  type: ContainerType
  label: string
  icon: string
  value: string
  valueClass?: string
}

const capacityRows = computed<CapacityDisplayRow[]>(() => {
  if (!props.capacity || props.capacity.length === 0) {
    return []
  }

  const byType = new Map<ContainerType, NonNullable<DisplayStorageEquipment['capacity']>[number]>()

  for (const row of props.capacity) {
    const type = resolveContainerTypeFromSelect(row.type)
    if (type) byType.set(type, row)
  }

  return [...CONTAINER_TYPE_OPTIONS]
    .sort((a, b) => a.label.localeCompare(b.label))
    .map(option => option.value)
    .filter(type => byType.has(type))
    .map((type) => {
      const row = byType.get(type)!

      return {
        type,
        label: CONTAINER_TYPE_LABELS[type],
        icon: CONTAINER_TYPE_ICONS[type],
        value: occupancyText(row),
        valueClass: row.capacity === 0 ? 'text-muted' : undefined
      }
    })
})

function occupancyText({ stored, capacity, reserved }: { stored: number, capacity: number, reserved: number }): string {
  return `${stored} / ${capacity}${reserved ? ` · ${reserved} reserved` : ''}`
}

const itemCapacityRows = computed(() =>
  (props.itemCapacity ?? [])
    .map(entry => ({
      type: entry.category,
      label: ITEM_TYPE_LABELS[entry.category],
      icon: ITEM_TYPE_ICONS[entry.category],
      value: occupancyText(entry),
      valueClass: entry.capacity === 0 ? 'text-muted' : undefined
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
)
</script>

<template>
  <div class="space-y-3">
    <div class="flex items-center gap-2">
      <NIcon
        name="i-lucide-package-open"
        class="text-muted"
      />
      <h4 class="text-sm font-semibold">
        Container occupancy and capacity
      </h4>
    </div>

    <div
      v-if="capacityRows.length > 0"
      class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4 text-sm"
    >
      <IndicatorIconText
        v-for="row in capacityRows"
        :key="row.type"
        :icon="row.icon"
        :label="row.label"
        :value="row.value"
        :value-class="row.valueClass"
      />
    </div>

    <p
      v-else
      class="text-sm text-muted"
    >
      No container type limits configured.
    </p>

    <NSeparator class="my-4" />

    <div class="flex items-center gap-2">
      <NIcon
        name="i-lucide-test-tubes"
        class="text-muted"
      />
      <h4 class="text-sm font-semibold">
        Item capacity and storage
      </h4>
    </div>

    <div
      v-if="itemCapacityRows.length > 0"
      class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4 text-sm"
    >
      <IndicatorIconText
        v-for="row in itemCapacityRows"
        :key="row.type"
        :icon="row.icon"
        :label="row.label"
        :value="row.value"
        :value-class="row.valueClass"
      />
    </div>

    <p
      v-else
      class="text-sm text-muted"
    >
      No item type limits configured.
    </p>
  </div>
</template>
