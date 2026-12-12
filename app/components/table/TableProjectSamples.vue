<script setup lang="ts">
import { createGlobalFilter, toSearchText } from '~/utils/table/globalFilter'
import type { ColumnDef, Table, VisibilityState } from '@tanstack/vue-table'
import type { ProjectSample } from '~~/types/projects'

interface SampleRow {
  sampleId: string
  scilifeName: string
  customerName: string
  sampleType: string
  progress: string
  statusAuto: string
  statusManual: string
  passedInitialQc: string
  passedLibraryQc: string
  passedSequencingQc: string
  totalReads: string
}

const props = defineProps<{
  samples: Record<string, ProjectSample>
  loading?: boolean
}>()

function roundNum(val: unknown, decimals = 2): string {
  if (val == null) return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return String(val)
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(decimals)
}

const columns: ColumnDef<SampleRow>[] = [
  {
    header: 'Sample ID',
    accessorKey: 'sampleId',
    meta: {
      una: {
        tableCell: 'text-primary-700 dark:text-primary-400 font-semibold',
        tableHead: UI_TABLE_HEAD
      }
    }
  },
  {
    header: 'Customer name',
    accessorKey: 'customerName'
  },
  {
    header: 'Sample type',
    accessorKey: 'sampleType'
  },
  {
    header: 'Progress',
    accessorKey: 'progress'
  },
  {
    header: 'Status (auto)',
    accessorKey: 'statusAuto'
  },
  {
    header: 'Status (manual)',
    accessorKey: 'statusManual'
  },
  {
    header: 'Initial QC',
    accessorKey: 'passedInitialQc'
  },
  {
    header: 'Library QC',
    accessorKey: 'passedLibraryQc'
  },
  {
    header: 'Total reads (M)',
    accessorKey: 'totalReads'
  }
]

const tableData = computed((): SampleRow[] => {
  return Object.entries(props.samples).map(([sampleId, sample]) => ({
    sampleId,
    scilifeName: sample.scilife_name ?? sampleId,
    customerName: sample.customer_name ?? sample.details?.customer_name ?? '—',
    sampleType: sample.details?.sample_type ?? '—',
    progress: sample.details?.progress ?? '—',
    statusAuto: sample.details?.['status_(auto)'] ?? '—',
    statusManual: sample.details?.['status_(manual)'] ?? '—',
    passedInitialQc: sample.details?.passed_initial_qc ?? '—',
    passedLibraryQc: sample.details?.passed_library_qc ?? '—',
    passedSequencingQc: sample.details?.passed_sequencing_qc ?? '—',
    totalReads: roundNum(sample.details?.['total_reads_(m)'])
  }))
})

const pagination = ref({
  pageSize: 20,
  pageIndex: 0
})

const expanded = ref<Record<string, boolean>>({})
const table = useTemplateRef<Table<SampleRow>>('table')

const globalFilter = ref('')
// Include the expanded-detail fields (plate, well, species, QC) so a search covers
// everything the user can see once a row is expanded, not just the visible columns.
const globalFilterFn = createGlobalFilter<SampleRow>((row) => {
  const sample = props.samples[row.sampleId]
  return toSearchText(
    row.sampleId,
    row.scilifeName,
    row.customerName,
    row.sampleType,
    row.progress,
    row.statusAuto,
    row.statusManual,
    row.passedInitialQc,
    row.passedLibraryQc,
    row.passedSequencingQc,
    row.totalReads,
    sample?.initial_plate_id,
    sample?.well_location,
    sample?.details?.species_name,
    sample?.details?.tissue_type,
    sample?.details?.storage_type,
    sample?.initial_qc?.initial_qc_status
  )
})
watch(globalFilter, () => {
  pagination.value.pageIndex = 0
})

const columnVisibility = ref<VisibilityState>({
  sampleType: false,
  progress: false,
  statusAuto: false
})

function getSampleByRow(row: SampleRow): ProjectSample | undefined {
  return props.samples[row.sampleId]
}
</script>

<template>
  <div class="w-full overflow-x-auto">
    <TableSearchField
      v-model="globalFilter"
      label="Search samples"
      placeholder="Sample ID, customer, species, QC…"
      hint="Searches loaded samples only"
    />
    <NSeparator class="mt-4" />
    <div class="flex flex-wrap gap-4">
      <NCheckbox
        v-for="tableColumn in (table?.getAllLeafColumns() ?? []).filter((col) => col.id !== 'expanded')"
        :key="tableColumn.id"
        :model-value="tableColumn.getIsVisible()"
        :label="tableColumn.id"
        @update:model-value="tableColumn.toggleVisibility()"
      />
    </div>
    <NSeparator />
    <NTable
      ref="table"
      v-model:expanded="expanded"
      v-model:column-visibility="columnVisibility"
      v-model:global-filter="globalFilter"
      :global-filter-fn="globalFilterFn"
      :loading="loading"
      :columns="columns"
      :data="tableData"
      :una="{
        tableRoot: UI_TABLE_FRAME,
        tableHead: UI_TABLE_HEAD,
        tableBody: UI_TABLE_EXPANDABLE_BODY
      }"
      :default-sort="{
        id: 'sampleId',
        desc: false
      }"
      :pagination="pagination"
      enable-sorting
      enable-multi-sort
      empty-text="No samples in this project"
      empty-icon="i-lucide-test-tubes"
    >
      <template #statusAuto-cell="{ cell }">
        <NBadge
          :badge="cell.row.original.statusAuto === 'Finished'
            ? 'solid-success'
            : cell.row.original.statusAuto === 'In Progress'
              ? 'solid-primary'
              : 'outline-gray'"
          :label="cell.row.original.statusAuto"
        />
      </template>
      <template #statusManual-cell="{ cell }">
        <NBadge
          :badge="cell.row.original.statusManual === 'Finished'
            ? 'solid-success'
            : cell.row.original.statusManual === 'Aborted'
              ? 'solid-error'
              : cell.row.original.statusManual === 'In Progress'
                ? 'solid-primary'
                : 'outline-gray'"
          :label="cell.row.original.statusManual"
        />
      </template>
      <template #passedInitialQc-cell="{ cell }">
        <NBadge
          v-if="cell.row.original.passedInitialQc !== '—'"
          :badge="cell.row.original.passedInitialQc === 'True' ? 'solid-success' : 'solid-error'"
          :label="cell.row.original.passedInitialQc === 'True' ? 'Passed' : 'Failed'"
          :icon="cell.row.original.passedInitialQc === 'True' ? 'i-lucide-check' : 'i-lucide-x'"
        />
        <span
          v-else
          class="text-muted"
        >—</span>
      </template>
      <template #passedLibraryQc-cell="{ cell }">
        <NBadge
          v-if="cell.row.original.passedLibraryQc !== '—'"
          :badge="cell.row.original.passedLibraryQc === 'True' ? 'solid-success' : 'solid-error'"
          :label="cell.row.original.passedLibraryQc === 'True' ? 'Passed' : 'Failed'"
          :icon="cell.row.original.passedLibraryQc === 'True' ? 'i-lucide-check' : 'i-lucide-x'"
        />
        <span
          v-else
          class="text-muted"
        >—</span>
      </template>

      <template #expanded="{ row }">
        <ProjectSampleExpandedPanel
          :sample-id="row.original.sampleId"
          :scilife-name="row.original.scilifeName"
          :customer-name="row.original.customerName"
          :sample="getSampleByRow(row.original)"
        />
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
  </div>
</template>
