<script setup lang="ts">
import type { ProjectStatusFields, ProjectPriority, ProjectSummary } from '~~/types/projects'
import type { TimelinePoint } from '~/utils/timeline'
import { formatDate } from '~/utils/dates/formatting'

/*
 * First panel of the project page: identity and status on top, the facts in captioned columns and
 * the key dates as a vertical strip beside them. The strip is left out for a project without dates.
 */
const props = defineProps<{
  summaryTitle?: string
  projectName: string
  projectId: string
  statusFields?: ProjectStatusFields
  priority?: ProjectPriority
  openDate?: string
  closeDate?: string
  noOfSamples?: number
  application?: string | null
  affiliation?: string
  contact?: string | null
  deliveryType?: string
  referenceGenome?: string
  summary?: ProjectSummary
  keyDates?: TimelinePoint[]
}>()

defineEmits<{ showTimeline: [] }>()

const subtitle = computed(() => [
  props.application,
  props.noOfSamples != null ? `${props.noOfSamples} samples` : undefined
].filter(Boolean).join(' · '))

const groups = computed(() => [
  {
    title: 'Project',
    facts: [
      { label: 'Application', value: props.application },
      { label: 'Affiliation', value: props.affiliation },
      { label: 'Contact', value: props.contact }
    ]
  },
  {
    title: 'Material',
    facts: [
      { label: 'Samples', value: props.noOfSamples != null ? String(props.noOfSamples) : null },
      { label: 'Reference genome', value: props.referenceGenome },
      { label: 'Delivery type', value: props.deliveryType }
    ]
  },
  {
    title: 'People',
    facts: [
      { label: 'Bioinfo', value: props.summary?.bioinfo_responsible },
      { label: 'Lab', value: props.summary?.lab_responsible }
    ]
  },
  {
    title: 'Progress',
    facts: [
      { label: 'Queued', value: props.summary?.queued },
      { label: 'Sequenced', value: props.summary?.all_samples_sequenced },
      { label: 'Delivered', value: props.summary?.all_raw_data_delivered }
    ]
  }
])

const dates = computed(() => [
  { label: 'Open date', value: formatDate(props.openDate) },
  { label: 'Close date', value: formatDate(props.closeDate) }
])
</script>

<template>
  <CardPanel
    :title="summaryTitle ?? projectName"
    :subtitle="subtitle"
  >
    <template #icon>
      <ProjectNumberCircles :project-name="projectName" />
    </template>

    <template #aside>
      <BadgesProject
        :project-id="projectId"
        :status-fields="statusFields"
        :priority="priority"
      />
    </template>

    <div class="flex flex-wrap gap-x-10 gap-y-6">
      <div class="grid min-w-0 flex-[1_1_32rem] grid-cols-[repeat(auto-fit,minmax(13.5rem,1fr))] content-start gap-x-8 gap-y-5">
        <TableFactGroup
          v-for="group in groups"
          :key="group.title"
          :title="group.title"
          :facts="group.facts"
        />
      </div>
      <TableFactGroup
        title="Key dates"
        class="w-full shrink-0 sm:w-64"
      >
        <TimelineVertical
          v-if="keyDates?.length"
          :points="keyDates"
          class="mt-4"
        />
        <dl v-else>
          <div
            v-for="fact in dates"
            :key="fact.label"
            class="flex justify-between gap-3 pt-2"
          >
            <dt class="text-muted">
              {{ fact.label }}
            </dt>
            <dd class="font-medium">
              {{ fact.value }}
            </dd>
          </div>
        </dl>
      </TableFactGroup>
    </div>

    <template #footer>
      <NButton
        btn="soft-primary hover:outline-primary"
        size="sm"
        trailing="i-lucide-arrow-right"
        label="Full timeline"
        @click="$emit('showTimeline')"
      />
    </template>
  </CardPanel>
</template>
