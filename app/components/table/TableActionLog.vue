<script setup lang="ts">
import { createGlobalFilter, toSearchText } from '~/utils/table/globalFilter'
import type { ColumnDef, Table } from '@tanstack/vue-table'
import { useQuery as useQueryColada } from '@pinia/colada'
import type { SerializedUserRef } from '~~/types/auth'
import type { DisplayInventoryActionLogEntry, InventoryActionChangeRecord } from '~~/types/inventory'
import type { InventoryActionType, InventoryFlagType } from '~~/schemas/inventory/metadata'
import { getActionTypeMeta } from '~/utils/inventory/actionLog'
import { formatDate } from '~/utils/dates/formatting'
import { containerActionLogQuery } from '~/utils/queries/inventory/containers'
import { itemActionLogQuery } from '~/utils/queries/inventory/items'

/* The action log of a container or an item, newest first. */
const props = withDefaults(defineProps<{
  kind: 'container' | 'item'
  /* The recent slice of the action log, passed from the parent entity. */
  entries: DisplayInventoryActionLogEntry[]
  /* Slug of the entity — used to fetch the full log on demand. */
  slug: string
  loading?: boolean
  /*
   * The server-side cap on recentActionLog (RECENT_LOG_ENTRIES). When the passed slice
   * is shorter than this, the full log is assumed already complete and the
   * "Load older entries" button is hidden.
   */
  recentCap?: number
}>(), {
  loading: false,
  recentCap: 10
})

interface ActionLogRow {
  actionType: InventoryActionType
  actionLabel: string
  user: SerializedUserRef
  userName: string
  timestamp: string
  flag: InventoryFlagType | null
  notes: string | null
  changes: InventoryActionChangeRecord[]
}

// Gate the full-log fetch: only runs after the user clicks "Load older entries".
const showFullLog = ref(false)
const { state: fullLogState, asyncStatus: fullLogStatus } = useQueryColada(() => ({
  ...(props.kind === 'item' ? itemActionLogQuery(props.slug) : containerActionLogQuery(props.slug)),
  enabled: showFullLog.value
}))

const fullLogLoaded = computed(() => showFullLog.value && fullLogState.value.status === 'success')

// Source entries: full log once loaded, otherwise the recent slice from the prop.
const sourceEntries = computed<DisplayInventoryActionLogEntry[]>(() =>
  fullLogLoaded.value ? (fullLogState.value.data ?? []) : props.entries
)

// Newest first.
const tableData = computed((): ActionLogRow[] =>
  [...sourceEntries.value]
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0))
    .map(entry => ({
      actionType: entry.actionType,
      actionLabel: getActionTypeMeta(entry.actionType).label,
      user: entry.firnUser,
      userName: entry.firnUser.name,
      timestamp: entry.timestamp,
      flag: entry.flag ?? null,
      notes: entry.notes ?? null,
      changes: entry.changes ?? []
    }))
)

const columns: ColumnDef<ActionLogRow>[] = [
  {
    header: 'Action',
    accessorKey: 'actionLabel',
    meta: { una: { tableHead: UI_TABLE_HEAD, tableCell: 'align-top' } }
  },
  {
    header: 'User',
    accessorKey: 'userName',
    meta: { una: { tableHead: UI_TABLE_HEAD, tableCell: 'align-top' } }
  },
  {
    header: 'When',
    accessorKey: 'timestamp',
    meta: { una: { tableHead: UI_TABLE_HEAD, tableCell: 'align-top' } }
  },
  {
    header: 'Flag',
    accessorKey: 'flag',
    meta: { una: { tableHead: UI_TABLE_HEAD, tableCell: 'align-top' } }
  }
]

const pagination = ref({ pageSize: 10, pageIndex: 0 })
const expanded = ref<Record<string, boolean>>({})
const table = useTemplateRef<Table<ActionLogRow>>('table')

const globalFilter = ref('')
const globalFilterFn = createGlobalFilter<ActionLogRow>(row => toSearchText(
  row.actionLabel,
  row.userName,
  row.flag,
  row.notes,
  row.changes.map(change => [change.field, change.before, change.after])
))
// NTable's autoResetPageIndex defaults to false, so reset to the first page manually
// whenever the filter changes to avoid landing on a now-empty page.
watch(globalFilter, () => {
  pagination.value.pageIndex = 0
})

// Show the button only while the recent slice may be truncated and the full log is not yet loaded.
const canLoadOlder = computed(() =>
  !fullLogLoaded.value && props.entries.length >= props.recentCap
)

function loadOlderEntries() {
  showFullLog.value = true
}
</script>

<template>
  <div class="w-full overflow-x-auto">
    <TableSearchField
      v-model="globalFilter"
      label="Search action log"
      placeholder="Action, user, notes, changes…"
      :hint="fullLogLoaded ? 'Searches the full log' : 'Searches loaded entries only'"
    />
    <NTable
      ref="table"
      v-model:expanded="expanded"
      v-model:global-filter="globalFilter"
      :global-filter-fn="globalFilterFn"
      :loading="loading"
      :columns="columns"
      :data="tableData"
      :pagination="pagination"
      :una="{ tableRoot: UI_TABLE_FRAME, tableHead: UI_TABLE_HEAD, tableBody: UI_TABLE_EXPANDABLE_BODY }"
      enable-sorting
      empty-text="No logged actions yet"
      empty-icon="i-lucide-history"
    >
      <template #actionLabel-cell="{ cell }">
        <BadgesInventoryAction :action-type="cell.row.original.actionType" />
      </template>

      <template #userName-cell="{ cell }">
        <IndicatorUserAvatar
          :user="cell.row.original.user"
          size="2"
        />
      </template>

      <template #timestamp-cell="{ cell }">
        <NTooltip :content="formatDate(cell.row.original.timestamp, { time: true, includeWeekday: true })">
          <span class="text-sm text-muted whitespace-nowrap">
            {{ formatDate(cell.row.original.timestamp, { relative: true }) }}
          </span>
        </NTooltip>
      </template>

      <template #flag-cell="{ cell }">
        <BadgesInventoryFlag
          v-if="cell.row.original.flag"
          :flag="cell.row.original.flag"
        />
        <span
          v-else
          class="text-muted"
        >—</span>
      </template>

      <template #expanded="{ row }">
        <InventoryActionLogPanel :entry="row.original" />
      </template>
    </NTable>

    <div class="flex flex-wrap items-center justify-between gap-4 overflow-auto px-2 mt-4">
      <div class="flex items-center gap-4">
        <NButton
          v-if="canLoadOlder"
          label="Load older entries"
          btn="soft-primary hover:outline-primary"
          leading="i-lucide-history"
          size="sm"
          :loading="fullLogStatus === 'loading'"
          @click="loadOlderEntries()"
        />
        <span
          v-if="(table?.getFilteredRowModel().rows.length ?? 0) > 10"
          class="text-sm font-medium"
        >
          Page {{ (table?.getState().pagination.pageIndex ?? 0) + 1 }} of
          {{ table?.getPageCount().toLocaleString() }}
        </span>
      </div>

      <NPagination
        v-if="(table?.getFilteredRowModel().rows.length ?? 0) > 10"
        :page="(table?.getState().pagination.pageIndex ?? 0) + 1"
        :total="table?.getFilteredRowModel().rows.length"
        show-edges
        :items-per-page="table?.getState().pagination.pageSize ?? 10"
        @update:page="table?.setPageIndex($event - 1)"
      />
    </div>
  </div>
</template>
