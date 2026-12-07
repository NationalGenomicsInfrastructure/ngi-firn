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
        tableHead: 'text-left bg-primary-700 dark:bg-primary-900 border-b-2 border-primary-100 dark:border-primary-400 text-primary-100 dark:text-primary-400 [&_button]:bg-transparent [&_button]:text-primary-100 [&_button]:hover:bg-primary-600 [&_button]:hover:text-primary-50 dark:[&_button]:bg-transparent dark:[&_button]:text-primary-400 dark:[&_button]:hover:bg-primary-800 dark:[&_button]:hover:text-primary-300'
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

const formattedProjects = computed((): FormattedProjectSummary[] | undefined => {
  return props.projects?.map((project) => {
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
      :data="formattedProjects || []"
      :una="{
        tableHead: 'text-left bg-primary-700 dark:bg-primary-900 border-b-2 border-primary-100 dark:border-primary-400 text-primary-100 dark:text-primary-400 [&_button]:bg-transparent [&_button]:text-primary-100 [&_button]:hover:bg-primary-600 [&_button]:hover:text-primary-50 dark:[&_button]:bg-transparent dark:[&_button]:text-primary-400 dark:[&_button]:hover:bg-primary-800 dark:[&_button]:hover:text-primary-300'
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
        <div class="-m-4 p-4 border-l-18 border-primary-700 dark:border-primary-900">
          <div class="flex justify-center my-3 p-2 bg-gray-100 dark:bg-gray-800">
            <h2 class="text-center text-xl font-semibold tracking-tight">
              {{ [row.original.projectNameFragments[0], ".", row.original.projectNameFragments[1], "(", row.original.project_id, ")"].filter(Boolean).join(' ') }}
            </h2>
          </div>
          <div class="p-4 text-sm bg-muted/30 rounded-md">
            <div class="grid grid-cols-1 xl:grid-cols-[auto_1fr_auto] gap-6 items-start">
              <div class="flex flex-col items-center gap-2 flex-shrink-0">
                <NAvatarGroup :max="2">
                  <NAvatar
                    :avatar="row.original.status === 'open' ? 'outline-primary' : 'outline-gray'"
                    :label="row.original.projectNameFragments[2] ?? '—'"
                    size="sm:md md:lg lg:xl"
                  />
                  <NAvatar
                    :avatar="row.original.status === 'open' ? 'outline-primary' : 'outline-gray'"
                    :label="row.original.projectNameFragments[3] ?? '—'"
                    size="sm:lg md:xl lg:2xl"
                  />
                </NAvatarGroup>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
                <IndicatorIconText
                  icon="i-lucide-building-2"
                  label="Affiliation"
                  :value="row.original.affiliation ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-user"
                  label="Contact"
                  :value="row.original.contact ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-dna"
                  label="Organism"
                  :value="row.original.organism ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-user-cog"
                  label="Coordinator"
                  :value="row.original.coordinator ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-flask-conical"
                  label="Lab responsible"
                  :value="row.original.lab_responsible ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-terminal"
                  label="Bioinfo responsible"
                  :value="row.original.bioinfo_responsible ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-signal"
                  label="Priority"
                  :value="row.original.priority ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-calendar"
                  label="Open date"
                  :value="row.original.open_dateFormatted ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-clock"
                  label="Modification time"
                  :value="row.original.modification_timeFormatted ?? '—'"
                />
                <IndicatorIconText
                  icon="i-lucide-calendar-check"
                  label="Close date"
                  :value="row.original.close_dateFormatted ?? '—'"
                />
              </div>

              <div class="flex items-end justify-end h-full">
                <NButton
                  label="View project details"
                  class="min-w-0 transition delay-300 ease-in-out"
                  btn="soft-primary hover:outline-primary"
                  leading="i-lucide-eye"
                  :to="`/projects/details/${row.original.project_id}`"
                />
              </div>
            </div>
          </div>
        </div>
      </template>
    </NTable>
    <div
      v-if="table?.getFilteredRowModel().rows.length ?? 0 > 10"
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
