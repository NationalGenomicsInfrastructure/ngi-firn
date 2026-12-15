<script setup lang="ts">
import { useStorage } from '@vueuse/core'
import type { ProjectDetails } from '~~/types/projects'
import { parseDetailsLinks } from '~~/schemas/projects'

const props = defineProps<{
  details?: ProjectDetails
}>()

// Store the open groups in local storage to persist between page loads
const ACCORDION_STORAGE_KEY = 'ngi-firn-project-details-accordion-open'
const storedOpenGroups = useStorage<string[]>(ACCORDION_STORAGE_KEY, [])

interface DetailGroup {
  label: string
  icon: string
  keys: string[]
}

const DETAIL_GROUPS: Record<string, DetailGroup> = {
  project_info: {
    label: 'Project information',
    icon: 'i-lucide-folder-open',
    keys: [
      'type', 'application', 'portal_id', 'customer_project_reference',
      'project_coordinator', 'project_category', 'organism',
      'reference_genome', 'funding_agency', 'sensitive_data', 'shared'
    ]
  },
  dates: {
    label: 'Dates',
    icon: 'i-lucide-calendar',
    keys: [
      'order_received', 'contract_received', 'contract_sent',
      'plates_sent', 'sample_information_received', 'samples_received',
      'queued', 'all_samples_sequenced', 'all_raw_data_delivered'
    ]
  },
  sequencing: {
    label: 'Sequencing',
    icon: 'i-lucide-dna',
    keys: [
      'sequencing_setup', 'sequencing_platform',
      'sequence_units_ordered_(lanes)', 'custom_primer',
      'low_diversity', 'flowcell'
    ]
  },
  library: {
    label: 'Library & sample',
    icon: 'i-lucide-flask-conical',
    keys: [
      'library_construction_method', 'sample_type', 'sample_units_ordered',
      'library_type_(ready-made_libraries)',
      'library_prep_option_single_cell_(hashing)',
      'library_prep_option_single_cell_(cite)',
      'library_prep_option_single_cell_(vdj)',
      'library_prep_option_single_cell_(feature)'
    ]
  },
  delivery: {
    label: 'Delivery',
    icon: 'i-lucide-truck',
    keys: [
      'delivery_type', 'best_practice_bioinformatics',
      'disposal_of_any_remaining_samples', 'custom_capture_design_id'
    ]
  },
  comments: {
    label: 'Comments',
    icon: 'i-lucide-message-square',
    keys: ['project_comment', 'customer_project_description']
  },
  signatures: {
    label: 'Signatures',
    icon: 'i-lucide-pen-tool',
    keys: [
      'signature_queued', 'signature_all_samples_sequenced',
      'signature_all_raw_data_delivered', 'signature_aborted'
    ]
  }
}

const EXCLUDED_KEYS = new Set([
  'links', 'running_notes', 'snic_checked', 'latest_sticky_note', 'aborted'
])

const ALL_GROUPED_KEYS = new Set(
  Object.values(DETAIL_GROUPS).flatMap(g => g.keys)
)

function formatLabel(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\(([^)]+)\)/g, '($1)')
    .replace(/^\w/, c => c.toUpperCase())
}

function formatValue(value: unknown): string {
  if (value == null) return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}

function getGroupEntries(groupKey: string) {
  if (!props.details) return []

  if (groupKey === 'other') {
    return Object.entries(props.details)
      .filter(([key, value]) =>
        !ALL_GROUPED_KEYS.has(key)
        && !EXCLUDED_KEYS.has(key)
        && value != null
        && String(value).trim() !== ''
      )
      .map(([key, value]) => ({
        key,
        label: formatLabel(key),
        value: formatValue(value)
      }))
  }

  const group = DETAIL_GROUPS[groupKey]
  if (!group) return []

  return group.keys
    .filter(key =>
      props.details?.[key] != null
      && String(props.details[key]).trim() !== ''
    )
    .map(key => ({
      key,
      label: formatLabel(key),
      value: formatValue(props.details![key])
    }))
}

const groups = computed(() => {
  if (!props.details) return []
  const result = Object.entries(DETAIL_GROUPS).map(([value, group]) => ({ value, label: group.label, icon: group.icon, entries: getGroupEntries(value) }))
  result.push({ value: 'other', label: 'Other', icon: 'i-lucide-more-horizontal', entries: getGroupEntries('other') })
  return result.filter(group => group.entries.length > 0)
})

const openGroups = ref<string[]>([])

watch(
  groups,
  (items) => {
    const values = items.map(i => i.value)
    if (values.length === 0) {
      openGroups.value = []
      return
    }
    const valid = storedOpenGroups.value.filter(v => values.includes(v))
    openGroups.value = valid.length > 0 ? valid : [values[0]!]
  },
  { immediate: true }
)

watch(
  openGroups,
  (val) => {
    storedOpenGroups.value = val
  },
  { deep: true }
)

/* The groups are native `details` elements: the browser opens and closes them, we keep the list. */
function onToggle(value: string, event: Event) {
  const open = (event.target as HTMLDetailsElement).open
  const isListed = openGroups.value.includes(value)
  if (open && !isListed) openGroups.value = [...openGroups.value, value]
  else if (!open && isListed) openGroups.value = openGroups.value.filter(v => v !== value)
}

const parsedLinks = computed(() => parseDetailsLinks(props.details?.links))
</script>

<template>
  <NAlert
    v-if="!details"
    alert="border-gray"
    title="No details"
    description="Project details are not available."
    icon="i-lucide-info"
  />
  <div v-else>
    <PageSectionHeading
      title="Details"
      :meta="`${groups.length} groups`"
      class="mb-3"
    />
    <div class="divide-y divide-primary-100 overflow-hidden rounded-[10px] border border-primary-100 bg-background dark:divide-primary-900 dark:border-primary-900">
      <details
        v-for="group in groups"
        :key="group.value"
        class="group"
        :open="openGroups.includes(group.value)"
        @toggle="onToggle(group.value, $event)"
      >
        <summary class="flex min-h-11 cursor-pointer list-none items-center gap-3 px-5 py-3 font-semibold hover:bg-primary-50 group-open:bg-primary-50 group-open:shadow-[inset_8px_0_0_rgb(var(--una-primary-700))] dark:hover:bg-primary-950 dark:group-open:bg-primary-950 [&::-webkit-details-marker]:hidden">
          <NIcon
            :name="group.icon"
            class="shrink-0 text-xl text-primary-700 dark:text-primary-400"
          />
          <span class="flex-1">{{ group.label }}</span>
          <span class="rounded-full bg-primary-100 px-2.5 text-xs font-semibold text-primary-700 dark:bg-primary-900 dark:text-primary-200">{{ group.entries.length }}</span>
          <NIcon
            name="i-lucide-chevron-down"
            class="shrink-0 text-lg text-muted transition-transform group-open:rotate-180"
          />
        </summary>
        <dl class="grid grid-cols-1 gap-x-10 px-6 pb-5 pt-2 text-sm lg:grid-cols-2">
          <div
            v-for="entry in group.entries"
            :key="entry.key"
            class="flex justify-between gap-3 border-b border-gray-100 py-2 dark:border-gray-800"
          >
            <dt class="text-muted">
              {{ entry.label }}
            </dt>
            <dd class="text-right font-medium">
              {{ entry.value }}
            </dd>
          </div>
        </dl>
      </details>
    </div>

    <template v-if="parsedLinks && Object.keys(parsedLinks).length > 0">
      <PageSectionHeading
        title="Links"
        :meta="`${Object.keys(parsedLinks).length} links`"
        class="mb-3 mt-8"
      />
      <div class="flex flex-wrap gap-2">
        <NHoverCard
          v-for="(link, key) in parsedLinks"
          :key="key"
        >
          <template #trigger>
            <NButton
              btn="soft-primary hover:outline-primary"
              size="sm"
            >
              {{ link.title || link.url || String(key) }}
            </NButton>
          </template>
          <template #content>
            <div class="space-y-2 text-sm">
              <p
                v-if="link.title"
                class="font-semibold"
              >
                {{ link.title }}
              </p>
              <p
                v-if="link.desc"
                class="text-muted"
              >
                {{ link.desc }}
              </p>
              <p
                v-if="link.user"
                class="text-muted"
              >
                Added by {{ link.user }}
                <span v-if="link.email"> ({{ link.email }})</span>
              </p>
              <p v-if="link.url">
                <a
                  :href="link.url"
                  target="_blank"
                  rel="noopener"
                  class="text-primary hover:underline break-all"
                >
                  {{ link.url }}
                </a>
              </p>
            </div>
          </template>
        </NHoverCard>
      </div>
    </template>
  </div>
</template>
