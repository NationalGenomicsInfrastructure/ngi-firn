<script setup lang="ts">
import { DateTime } from 'luxon'
import type { Project } from '~~/types/projects'
import type { TimelinePoint } from '~/utils/timeline'
import { getProjectTimelineEntries, getTimelineEntryIcon } from '~/utils/projects/timeline-entries'
import { formatDate, type DateFormatOptions } from '~/utils/dates/formatting'

const props = defineProps<{
  project?: Project | null
}>()

const relativeDates = ref(false)
const includeWeekday = ref(false)
const formatOptions = computed<DateFormatOptions>(() => ({
  relative: relativeDates.value,
  includeWeekday: includeWeekday.value,
  time: false
}))

watch(relativeDates, (isRelative) => {
  if (!isRelative) return
  if (includeWeekday.value) includeWeekday.value = false
})

watch(includeWeekday, (isRelative) => {
  if (!isRelative) return
  if (relativeDates.value) relativeDates.value = false
})

const timelineDates = computed(() => getProjectTimelineEntries(props.project))

/* One point per day, today among them: filled dots are behind us, hollow ones still ahead. */
const points = computed((): TimelinePoint[] => {
  const today = DateTime.local()
  const days = timelineDates.value.map(day => ({
    key: String(day.date.toMillis()),
    title: formatDate(day.date.toISO() ?? undefined, formatOptions.value),
    hollow: day.date > today,
    entries: day.entries.map(entry => ({ icon: getTimelineEntryIcon(entry.source), label: entry.label, context: entry.context })),
    at: day.date
  }))
  if (!days.length) return []
  const marker = { key: 'today', caption: 'Today', title: formatDate(today.toISO() ?? undefined, formatOptions.value), hollow: true, entries: [], at: today }
  return [...days, marker]
    .sort((a, b) => a.at.toMillis() - b.at.toMillis())
    .map(({ at: _at, ...point }) => point)
})

const hasEntries = computed(() => timelineDates.value.length > 0)
</script>

<template>
  <div class="mx-auto mt-6 max-w-2xl px-1">
    <PageSectionHeading
      title="Timeline"
      :meta="`${timelineDates.length} days`"
      class="mb-3"
    />
    <CardPanel edge="gray">
      <div class="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <CardHeading
          title="Chronological view of all date-bearing project events."
          icon="i-lucide-calendar"
          as="h3"
        />
        <div class="flex flex-wrap gap-x-5 gap-y-2">
          <NFormGroup
            :label="relativeDates ? 'Dates: relative' : 'Dates: absolute'"
            :una="{ formGroupLabel: UI_LABEL_STYLE }"
          >
            <NSwitch v-model="relativeDates" />
          </NFormGroup>
          <NFormGroup
            :label="includeWeekday ? 'Weekdays: show' : 'Weekdays: hide'"
            :una="{ formGroupLabel: UI_LABEL_STYLE }"
          >
            <NSwitch v-model="includeWeekday" />
          </NFormGroup>
        </div>
      </div>

      <NAlert
        v-if="!hasEntries"
        alert="border-gray"
        title="No dates available"
        description="No dates available for this project."
        icon="i-lucide-calendar-off"
        class="text-center py-8"
      />
      <TimelineVertical
        v-else
        :points="points"
      />
    </CardPanel>
  </div>
</template>
