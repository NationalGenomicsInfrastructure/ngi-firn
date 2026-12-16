<script setup lang="ts">
import { projectNameFragments } from '~/utils/projects/name'
import { createGlobalFilter, toSearchText } from '~/utils/table/globalFilter'
import type { ColumnDef, Table } from '@tanstack/vue-table'
import type { ProjectSummaryListItemSchema } from '~~/schemas/projects'
import { formatDate } from '~/utils/dates/formatting'

interface FormattedProjectSummary extends ProjectSummaryListItemSchema {
  open_dateFormatted: string
  close_dateFormatted: string
  modification_timeFormatted: string
  projectNameFragments: string[]
}

const props = defineProps<{
  projects: ProjectSummaryListItemSchema[] | undefined
  loading: boolean
}>()

const columns: ColumnDef<FormattedProjectSummary>[] = [
  {
    header: 'Project ID',
    accessorKey: 'project_id',
    meta: {
      una: {
        tableCell: 'text-primary-700 dark:text-primary-400 font-semibold',
        tableHead: UI_TABLE_HEAD
      }
    }
  },
  {
    header: 'Project name',
    accessorKey: 'project_name'
  },
  {
    header: 'Application',
    accessorKey: 'application'
  },
  {
    header: 'No. samples',
    accessorKey: 'no_samples'
  },
  {
    header: 'Open date',
    accessorKey: 'open_date'
  },
  {
    header: 'Status',
    accessorKey: 'status'
  }
]

const pagination = ref({
  pageSize: 10,
  pageIndex: 0
})

const expanded = ref<Record<string, boolean>>({})
const table = useTemplateRef<Table<FormattedProjectSummary>>('table')

const globalFilter = ref('')
const globalFilterFn = createGlobalFilter<FormattedProjectSummary>(row => toSearchText(
  row.project_id,
  row.project_name,
  row.application,
  row.affiliation,
  row.contact,
  row.priority,
  row.organism,
  row.coordinator,
  row.lab_responsible,
  row.bioinfo_responsible,
  row.status,
  row.no_samples
))
watch(globalFilter, () => {
  pagination.value.pageIndex = 0
})

const relativeDates = ref(false)
const includeWeekday = ref(false)

// Never return `undefined` and never build a fresh `[]` per render. NTable falls back to
// `data ?? []`, which creates a new array on every read, and a new array counts as new data:
// the table resets its page index and re-renders in a loop (a stall in production, a
// "Maximum recursive updates" error in dev). Mapping `?? []` inside a computed gives one
// stable array until the input changes.
const formattedProjects = computed((): FormattedProjectSummary[] => {
  return (props.projects ?? []).map((project) => {
    const formatOptions = {
      relative: relativeDates.value,
      includeWeekday: includeWeekday.value,
      time: false
    }
    return {
      ...project,
      open_dateFormatted: formatDate(project.open_date, formatOptions),
      close_dateFormatted: formatDate(project.close_date, formatOptions),
      modification_timeFormatted: formatDate(project.modification_time, formatOptions),
      projectNameFragments: projectNameFragments(project.project_name)
    }
  })
})

watch(relativeDates, (isRelative) => {
  if (!isRelative) return
  if (includeWeekday.value) includeWeekday.value = false
})

watch(includeWeekday, (isRelative) => {
  if (!isRelative) return
  if (relativeDates.value) relativeDates.value = false
})
</script>

<template>
  <div class="w-full flex justify-center mb-6">
    <div class="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-8">
      <NFormGroup
        :label="relativeDates ? 'Dates: relative' : 'Dates: absolute'"
        :una="{ formGroupLabel: 'text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium' }"
      >
        <NSwitch
          v-model="relativeDates"
        />
      </NFormGroup>
      <NFormGroup
        :label="includeWeekday ? 'Weekdays: show' : 'Weekdays: hide'"
        :una="{ formGroupLabel: 'text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium' }"
      >
        <NSwitch
          v-model="includeWeekday"
        />
      </NFormGroup>
    </div>
  </div>
  <div class="w-full overflow-x-auto">
    <TableSearchField
      v-model="globalFilter"
      label="Filter projects"
      placeholder="ID, name, application, contact…"
      hint="(only currently loaded)"
    />
    <NTable
      ref="table"
      v-model:expanded="expanded"
      v-model:global-filter="globalFilter"
      :global-filter-fn="globalFilterFn"
      :loading="loading"
      :columns="columns"
      :data="formattedProjects"
      :una="{
        tableRoot: UI_TABLE_FRAME,
        tableHead: UI_TABLE_HEAD,
        tableBody: UI_TABLE_EXPANDABLE_BODY
      }"
      :default-sort="{
        id: 'modification_time',
        desc: true
      }"
      :pagination="pagination"
      enable-sorting
      enable-multi-sort
      empty-text="No projects"
      empty-icon="i-lucide-folder"
    >
      <template #open_date-cell="{ cell }">
        {{ cell.row.original.open_dateFormatted }}
      </template>
      <template #project_name-cell="{ cell }">
        <ProjectHighlightedText
          v-if="cell.row.original.highlights?.project_name"
          :text="cell.row.original.highlights.project_name"
        />
        <span
          v-else-if="cell.row.original.projectNameFragments?.length"
          class="inline-flex flex-wrap items-baseline gap-x-0.5"
        >
          <span class="prose prose-primary">{{ cell.row.original.projectNameFragments[0] }}</span>
          <span v-if="cell.row.original.projectNameFragments[1]">{{ cell.row.original.projectNameFragments[1] }}&nbsp;</span>
          <template v-if="cell.row.original.projectNameFragments[2]">
            <span class="prose-sm tabular-nums text-primary-300 dark:text-primary-200">{{ cell.row.original.projectNameFragments[2] }}</span>
          </template> /
          <template v-if="cell.row.original.projectNameFragments[3]">
            <span class="prose-sm tabular-nums text-primary-300 dark:text-primary-200">{{ cell.row.original.projectNameFragments[3] }}</span>
          </template>
        </span>
        <p
          v-if="cell.row.original.highlights?.snippet"
          class="mt-1 max-w-md text-xs text-muted"
        >
          <ProjectHighlightedText :text="cell.row.original.highlights.snippet" />
        </p>
      </template>
      <template #application-cell="{ cell }">
        <ProjectHighlightedText
          v-if="cell.row.original.highlights?.application"
          :text="cell.row.original.highlights.application"
        />
        <template v-else>
          {{ cell.row.original.application ?? '' }}
        </template>
      </template>
      <template #status-cell="{ cell }">
        <div class="flex flex-row items-center gap-2 flex-shrink-0">
          <NBadge
            :una="{
              badgeDefaultVariant: cell.row.original.status === 'open' ? 'badge-soft' : 'badge-soft-gray'
            }"
            class="capitalize"
            :label="cell.row.original.status ?? '—'"
          />
          <ProjectBookmarkToggle
            :project-id="cell.row.original.project_id"
            :project-name="cell.row.original.project_name"
            variant="ghost"
            size="xs"
          />
          <NTooltip
            content="View project details"
          >
            <NButton
              label="i-lucide-file-input"
              icon
              btn="ghost-gray"
              size="xs"
              :to="`/projects/details/${cell.row.original.project_id}`"
            />
          </NTooltip>
        </div>
      </template>

      <template #expanded="{ row }">
        <ProjectExpandedPanel :project="row.original" />
      </template>
    </NTable>
    <div
      v-if="(table?.getFilteredRowModel().rows.length ?? 0) > 10"
      class="flex flex-wrap items-center justify-between gap-4 overflow-auto px-2 mt-4"
    >
      <div
        class="flex items-center justify-center text-sm font-medium"
      >
        Page {{ (table?.getState().pagination.pageIndex ?? 0) + 1 }} of
        {{ table?.getPageCount().toLocaleString() }}
      </div>

      <NPagination
        :page="(table?.getState().pagination.pageIndex ?? 0) + 1"
        :total="table?.getFilteredRowModel().rows.length"
        show-edges
        :items-per-page="table?.getState().pagination.pageSize ?? 5"
        @update:page="table?.setPageIndex($event - 1)"
      />
    </div>
  </div>
</template>
