<script setup lang="ts">
import { createGlobalFilter, toSearchText } from '~/utils/table/globalFilter'
import type { ColumnDef, RowSelectionState, Table } from '@tanstack/vue-table'
import type { DisplayStorageEquipment } from '~~/types/inventory'
import { EQUIPMENT_TYPE_LABELS } from '~/utils/inventory/equipment'
import { formatTemperature } from '~/utils/inventory/temperature'

const props = defineProps<{
  equipment: DisplayStorageEquipment[]
  loading?: boolean
}>()

interface EquipmentRow {
  slug: string
  name: string
  label: string | null
  equipmentType: DisplayStorageEquipment['equipmentType']
  typeLabel: string
  parentRoomName: string
  parentRoomSlug: string
  temperatureCelsius: number | null
  temperatureLabel: string
  manufacturer: string | null
  model: string | null
  serialNumber: string | null
  description: string | null
  isActive: boolean
  barcode: string | null
  capacity: DisplayStorageEquipment['capacity']
  itemCapacity: DisplayStorageEquipment['itemCapacity']
}

// Keep every column visually uniform: links and badges share the table's `text-sm`
// weight/size instead of the badge preset's smaller `text-xs`.
const TABLE_LINK_STYLE = 'text-sm font-medium hover:underline'
const TABLE_BADGE_UNA = { badge: '!text-sm !font-medium' }

const columns: ColumnDef<EquipmentRow>[] = [
  {
    header: 'Name',
    accessorKey: 'name',
    meta: {
      una: {
        tableCell: 'text-primary-700 dark:text-primary-400 font-medium',
        tableHead: UI_TABLE_HEAD
      }
    }
  },
  { header: 'Type', accessorKey: 'typeLabel' },
  { header: 'Room', accessorKey: 'parentRoomName' },
  { header: 'Temperature', accessorKey: 'temperatureLabel' },
  { header: 'Status', accessorKey: 'isActive' }
]

const tableData = computed((): EquipmentRow[] => {
  return props.equipment.map(eq => ({
    slug: eq.slug,
    name: eq.name,
    label: eq.label,
    equipmentType: eq.equipmentType,
    typeLabel: EQUIPMENT_TYPE_LABELS[eq.equipmentType] ?? eq.equipmentType,
    parentRoomName: eq.parentRoom.name,
    parentRoomSlug: eq.parentRoom.slug,
    temperatureCelsius: eq.temperatureCelsius,
    temperatureLabel: formatTemperature(eq.temperatureCategory, eq.temperatureCelsius),
    manufacturer: eq.manufacturer,
    model: eq.model,
    serialNumber: eq.serialNumber,
    description: eq.description,
    isActive: eq.isActive,
    barcode: eq.barcode,
    capacity: eq.capacity,
    itemCapacity: eq.itemCapacity
  }))
})

const pagination = ref({ pageSize: 20, pageIndex: 0 })
const expanded = ref<Record<string, boolean>>({})
const select = ref<RowSelectionState>()
const table = useTemplateRef<Table<EquipmentRow>>('table')

const globalFilter = ref('')
const globalFilterFn = createGlobalFilter<EquipmentRow>(row => toSearchText(
  row.name,
  row.label,
  row.typeLabel,
  row.parentRoomName,
  row.temperatureLabel,
  row.manufacturer,
  row.model,
  row.serialNumber,
  row.description,
  row.slug,
  row.isActive ? 'active' : 'inactive'
))
// NTable's autoResetPageIndex defaults to false, so reset to the first page manually
// whenever the filter changes to avoid landing on a now-empty page.
watch(globalFilter, () => {
  pagination.value.pageIndex = 0
})

const equipmentBySlug = computed(() => new Map(props.equipment.map(eq => [eq.slug, eq])))
// Referencing select.value keeps this reactive to selection changes.
const selectedEquipment = computed<DisplayStorageEquipment[]>(() => {
  void select.value
  return (table.value?.getFilteredSelectedRowModel().rows ?? [])
    .map(row => equipmentBySlug.value.get(row.original.slug))
    .filter((eq): eq is DisplayStorageEquipment => eq != null)
})
const selectedPrintables = computed(() => selectedEquipment.value.map(eq => ({
  entityKind: 'equipment' as const,
  slug: eq.slug,
  name: eq.name,
  barcode: eq.barcode
})))
</script>

<template>
  <div class="w-full overflow-x-auto">
    <TableSearchField
      v-model="globalFilter"
      label="Search equipment"
      placeholder="Name, room, manufacturer, serial…"
    />
    <NTable
      ref="table"
      v-model:expanded="expanded"
      v-model:row-selection="select"
      v-model:global-filter="globalFilter"
      :global-filter-fn="globalFilterFn"
      :loading="loading"
      :columns="columns"
      :data="tableData"
      :una="{ tableRoot: UI_TABLE_FRAME, tableHead: UI_TABLE_HEAD, tableBody: UI_TABLE_EXPANDABLE_BODY }"
      :pagination="pagination"
      enable-row-selection
      enable-sorting
      enable-multi-sort
      empty-text="No storage equipment found"
      empty-icon="i-lucide-thermometer-snowflake"
    >
      <template #name-cell="{ cell }">
        <NuxtLink
          :to="`/inventory/equipment/${encodeURIComponent(cell.row.original.slug)}/contents`"
          class="text-primary-400 dark:text-primary-600"
          :class="TABLE_LINK_STYLE"
        >
          {{ cell.row.original.name }}
        </NuxtLink>
      </template>

      <template #typeLabel-cell="{ cell }">
        <NBadge
          :label="cell.row.original.typeLabel"
          badge="soft-primary"
          :una="TABLE_BADGE_UNA"
        />
      </template>

      <template #parentRoomName-cell="{ cell }">
        <NuxtLink
          v-if="cell.row.original.parentRoomSlug"
          :to="`/inventory/rooms/${encodeURIComponent(cell.row.original.parentRoomSlug)}`"
          class="text-muted"
          :class="TABLE_LINK_STYLE"
        >
          {{ cell.row.original.parentRoomName }}
        </NuxtLink>
        <span
          v-else
          class="text-muted text-sm font-medium"
        >{{ cell.row.original.parentRoomName }}</span>
      </template>

      <template #isActive-cell="{ cell }">
        <div class="flex items-center justify-between gap-6 w-full">
          <NBadge
            :label="cell.row.original.isActive ? 'Active' : 'Inactive'"
            :badge="cell.row.original.isActive ? 'solid-success' : 'solid-gray'"
            :una="TABLE_BADGE_UNA"
          />
          <NTooltip
            content="View equipment details"
          >
            <NButton
              label="i-lucide-file-input"
              icon
              btn="ghost-gray"
              size="xs"
              :to="`/inventory/equipment/${encodeURIComponent(cell.row.original.slug)}/details`"
            />
          </NTooltip>
        </div>
      </template>

      <template #expanded="{ row }">
        <InventoryEquipmentExpandedPanel :equipment="row.original" />
      </template>
    </NTable>

    <div
      v-if="(table?.getFilteredRowModel().rows.length ?? 0) > 20"
      class="flex flex-wrap items-center justify-between gap-4 overflow-auto px-2 mt-4"
    >
      <div class="flex items-center justify-center text-sm font-medium">
        Page {{ (table?.getState().pagination.pageIndex ?? 0) + 1 }} of
        {{ table?.getPageCount().toLocaleString() }}
      </div>

      <NPagination
        :page="(table?.getState().pagination.pageIndex ?? 0) + 1"
        :total="table?.getFilteredRowModel().rows.length"
        show-edges
        :items-per-page="table?.getState().pagination.pageSize ?? 20"
        @update:page="table?.setPageIndex($event - 1)"
      />
    </div>

    <div
      v-if="selectedEquipment.length > 0"
      class="flex flex-wrap items-center justify-between gap-4 px-2 mt-4"
    >
      <div class="flex-1 text-sm text-muted">
        {{ selectedEquipment.length }} of
        {{ table?.getFilteredRowModel().rows.length }} equipment unit(s) selected.
      </div>
      <div class="flex flex-wrap gap-3 justify-end">
        <DialogPrintBarcodes :entities="selectedPrintables" />
      </div>
    </div>
  </div>
</template>
