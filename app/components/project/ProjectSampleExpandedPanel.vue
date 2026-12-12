<script setup lang="ts">
import type { ProjectSample } from '~~/types/projects'
import { formatDate } from '~/utils/dates/formatting'
import { getSampleTimelineEntries, getTimelineEntryIcon } from '~/utils/projects/timeline-entries'

/*
 * Expanded row of the sample table: the sample's facts, its initial QC with the values as small
 * tiles, and its dated events from top to bottom. A sample has no page of its own, so no link.
 */
const props = defineProps<{
  sampleId: string
  scilifeName: string
  customerName: string
  sample?: ProjectSample
}>()

function roundNum(value: unknown, decimals = 2): string {
  const number = Number(value)
  if (Number.isNaN(number)) return String(value)
  return Number.isInteger(number) ? String(number) : number.toFixed(decimals)
}

const subtitle = computed(() =>
  [props.customerName, props.scilifeName].filter(name => name && name !== '—' && name !== props.sampleId).join(' · ')
)

const facts = computed(() => {
  const sample = props.sample
  const finished = sample?.isFinishedLib
  return [
    // Only some projects record these three
    ...[
      { label: 'Species', value: sample?.details?.species_name },
      { label: 'Tissue type', value: sample?.details?.tissue_type },
      { label: 'Storage', value: sample?.details?.storage_type }
    ].filter(fact => fact.value),
    { label: 'Plate ID', value: sample?.initial_plate_id },
    { label: 'Well location', value: sample?.well_location },
    { label: 'First initial QC', value: sample?.first_initial_qc_start_date },
    { label: 'First prep start', value: sample?.first_prep_start_date },
    { label: 'Finished library', value: finished == null ? null : finished ? 'Yes' : 'No' }
  ]
})

const qcStatus = computed(() => props.sample?.initial_qc?.initial_qc_status)

const qcStatusBadge = computed(() => {
  const status = qcStatus.value?.toLowerCase() ?? ''
  if (status.startsWith('pass')) return 'solid-success'
  return status.startsWith('fail') ? 'solid-error' : 'outline-gray'
})

const qcValues = computed(() => {
  const qc = props.sample?.initial_qc
  if (!qc) return []
  return [
    { caption: 'Concentration', value: qc.concentration, unit: qc.conc_units, decimals: 2 },
    { caption: 'Volume', value: qc['volume_(ul)'], unit: 'µl', decimals: 2 },
    { caption: 'Amount', value: qc['amount_(ng)'], unit: 'ng', decimals: 2 },
    { caption: 'Size', value: qc['size_(bp)'], unit: 'bp', decimals: 0 }
  ]
    .filter(figure => figure.value != null)
    .map(figure => ({
      caption: figure.caption,
      value: roundNum(figure.value, figure.decimals),
      unit: figure.unit
    }))
})

const timeline = computed(() =>
  getSampleTimelineEntries(props.sample as Record<string, unknown> | undefined, props.sampleId)
)
</script>

<template>
  <TableExpandedPanel
    :title="sampleId"
    :subtitle="subtitle"
  >
    <template #icon>
      <span
        class="flex size-11 shrink-0 p-2 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
        aria-hidden="true"
      >
        <NIcon
          name="i-lucide-test-tube"
          class="text-2xl"
        />
      </span>
    </template>

    <div class="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-x-8 gap-y-5">
      <TableFactGroup
        title="Sample"
        :facts="facts"
      />

      <TableFactGroup title="Initial QC">
        <div class="space-y-3 pt-3">
          <p
            v-if="!qcStatus && !qcValues.length"
            class="text-muted"
          >
            No initial QC recorded.
          </p>
          <NBadge
            v-if="qcStatus"
            :badge="qcStatusBadge"
            :label="qcStatus"
          />
          <div
            v-if="qcValues.length"
            class="grid grid-cols-2 gap-2"
          >
            <div
              v-for="figure in qcValues"
              :key="figure.caption"
              class="rounded-[10px] border border-primary-100 bg-background px-3 py-2 dark:border-primary-900"
            >
              <p :class="UI_LABEL_STYLE">
                {{ figure.caption }}
              </p>
              <p class="mt-0.5 text-lg font-bold tabular-nums">
                {{ figure.value }}
                <span class="text-[13px] font-medium text-muted">{{ figure.unit }}</span>
              </p>
            </div>
          </div>
        </div>
      </TableFactGroup>

      <TableFactGroup title="Timeline">
        <p
          v-if="!timeline.length"
          class="pt-2 text-muted"
        >
          No dates available for this sample.
        </p>
        <ol
          v-else
          class="pt-3"
        >
          <li
            v-for="(day, index) in timeline"
            :key="day.date.toMillis()"
            class="flex gap-3"
          >
            <div
              class="flex flex-col items-center"
              aria-hidden="true"
            >
              <span class="flex size-4 shrink-0 p-1 items-center justify-center rounded-full bg-primary-700 text-[13px] font-semibold text-white dark:bg-primary-600">
                {{ index + 1 }}
              </span>
              <span
                v-if="index < timeline.length - 1"
                class="w-0.5 flex-1 bg-primary-200 dark:bg-primary-800"
              />
            </div>
            <div class="min-w-0 flex-1 pt-1 pb-3">
              <p class="font-semibold">
                {{ formatDate(day.date.toISO() ?? undefined) }}
              </p>
              <ul class="mt-1 space-y-1">
                <li
                  v-for="(entry, entryIndex) in day.entries"
                  :key="entryIndex"
                  class="flex items-start gap-2"
                >
                  <NIcon
                    :name="getTimelineEntryIcon(entry.source)"
                    class="mt-0.5 shrink-0 text-primary-700 dark:text-primary-400"
                  />
                  <span class="min-w-0 break-words">
                    {{ entry.label }}
                    <span
                      v-if="entry.context"
                      class="text-muted"
                    >({{ entry.context }})</span>
                  </span>
                </li>
              </ul>
            </div>
          </li>
        </ol>
      </TableFactGroup>
    </div>
  </TableExpandedPanel>
</template>
