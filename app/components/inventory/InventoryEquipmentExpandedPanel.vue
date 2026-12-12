<script setup lang="ts">
import type { DisplayStorageEquipment } from '~~/types/inventory'
import { CAPACITY_PROGRESS, capacityNote, capacityStatus } from '~/utils/inventory/container'
import { getChildTypeMeta } from '~/utils/inventory/item'

/*
 * Expanded row of the equipment table: how full the unit is, one line per category, beside its
 * hardware facts. A unit can take many categories, hence bars instead of the tiles used for
 * containers. Type, room, temperature and status are left to the row itself.
 */
const props = defineProps<{
  equipment: {
    slug: string
    name: string
    label: string | null
    barcode: string | null
    manufacturer: string | null
    model: string | null
    serialNumber: string | null
    description: string | null
    capacity: DisplayStorageEquipment['capacity']
    itemCapacity: DisplayStorageEquipment['itemCapacity']
  }
}>()

function toBars(entries: { key: string, label: string, stored: number, capacity: number, reserved: number }[]) {
  return entries
    // A category that takes nothing and holds nothing says nothing
    .filter(entry => entry.capacity > 0 || entry.stored > 0)
    .map((entry) => {
      const status = capacityStatus(entry.stored + entry.reserved, entry.capacity)
      const free = Math.max(entry.capacity - entry.stored - entry.reserved, 0)
      return {
        ...entry,
        progress: CAPACITY_PROGRESS[status],
        note: capacityNote(status, free, entry.reserved)
      }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

const columns = computed(() => [
  {
    title: 'Containers',
    empty: 'No container limits configured.',
    bars: toBars((props.equipment.capacity ?? []).map(entry => ({
      key: entry.type,
      label: getChildTypeMeta('container', entry.type).label,
      stored: entry.stored,
      capacity: entry.capacity,
      reserved: entry.reserved
    })))
  },
  {
    title: 'Items',
    empty: 'No item limits configured.',
    bars: toBars((props.equipment.itemCapacity ?? []).map(entry => ({
      key: entry.category,
      label: getChildTypeMeta('item', entry.category).label,
      stored: entry.stored,
      capacity: entry.capacity,
      reserved: entry.reserved
    })))
  }
])

const hardware = computed(() => [
  { label: 'Manufacturer', value: props.equipment.manufacturer },
  { label: 'Model', value: props.equipment.model },
  { label: 'Serial number', value: props.equipment.serialNumber },
  { label: 'Barcode', value: props.equipment.barcode }
])

const subtitle = computed(() => [props.equipment.label, props.equipment.slug].filter(Boolean).join(' · '))

const url = computed(() => `/inventory/equipment/${encodeURIComponent(props.equipment.slug)}`)
</script>

<template>
  <TableExpandedPanel
    :title="equipment.name"
    :subtitle="subtitle"
    :to="`${url}/details`"
    link-label="View details"
  >
    <template #icon>
      <span
        class="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
        aria-hidden="true"
      >
        <NIcon
          name="i-lucide-refrigerator"
          class="text-2xl"
        />
      </span>
    </template>

    <div class="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-8 gap-y-5">
      <TableFactGroup
        v-for="column in columns"
        :key="column.title"
        :title="column.title"
      >
        <p
          v-if="!column.bars.length"
          class="pt-2 text-muted"
        >
          {{ column.empty }}
        </p>
        <ul v-else>
          <li
            v-for="bar in column.bars"
            :key="bar.key"
            class="pt-2"
          >
            <div class="flex items-center gap-3">
              <span class="w-28 shrink-0 truncate">{{ bar.label }}</span>
              <NProgress
                class="min-w-0 flex-1"
                :model-value="bar.stored"
                :max="Math.max(bar.capacity, 1)"
                :progress="bar.progress"
                size="sm"
                :aria-label="`${bar.label}: ${bar.stored} of ${bar.capacity}`"
              />
              <span class="w-16 shrink-0 text-right font-semibold tabular-nums">{{ bar.stored }} / {{ bar.capacity }}</span>
            </div>
            <p class="pl-31 text-xs text-muted">
              {{ bar.note }}
            </p>
          </li>
        </ul>
      </TableFactGroup>

      <TableFactGroup
        title="Hardware"
        :facts="hardware"
      />
    </div>

    <p
      v-if="equipment.description"
      class="text-muted"
    >
      {{ equipment.description }}
    </p>

    <template #actions>
      <NButton
        btn="solid-primary"
        size="sm"
        leading="i-lucide-refrigerator"
        label="View contents"
        :to="`${url}/contents`"
      />
    </template>
  </TableExpandedPanel>
</template>
