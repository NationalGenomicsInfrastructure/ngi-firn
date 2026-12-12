<script setup lang="ts">
import { DateTime } from 'luxon'
import type { SerializedEntityRef } from '~~/types/inventory'
import type { InventoryStatusType } from '~~/schemas/inventory/metadata'
import { getContainerStatusMeta } from '~/utils/inventory/container'
import { daysUntil, formatDate } from '~/utils/dates/formatting'

/*
 * Expanded row of the item table. Which panel is shown depends on what has been filled in, not on
 * the item's classification, which is logged inconsistently for the same kind of item:
 *
 * 1. quantity or concentration set → key figures
 * 2. opening or expiry date set    → lifecycle
 * 3. otherwise                     → all facts, grouped, with the gaps visible
 *
 * The first two show only values that exist.
 */
const props = defineProps<{
  item: {
    slug: string
    name: string
    label: string | null
    typeLabel: string
    typeIcon: string
    status: InventoryStatusType
    quantity: number | null
    unit: string | null
    concentration: number | null
    concentrationUnit: string | null
    positionLabel: string | null
    arrivalDate: string | null
    openingDate: string | null
    expiryDate: string | null
    lotNumber: string | null
    barcode: string | null
    description: string | null
    parentName: string
    projectRefs: SerializedEntityRef[]
  }
}>()

const EXPIRY_WARNING_DAYS = 30

const EXPIRY_STYLES = {
  soon: { text: 'text-amber-800 dark:text-amber-300', tile: 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200', dot: 'border-amber-600' },
  expired: { text: 'text-red-700 dark:text-red-300', tile: 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200', dot: 'border-red-600' }
}

function withUnit(value: number | null, unit: string | null): string | null {
  if (value == null) return null
  return unit ? `${value} ${unit}` : String(value)
}

const date = (value: string | null) => value ? formatDate(value) : null

const quantity = computed(() => withUnit(props.item.quantity, props.item.unit))
const concentration = computed(() => withUnit(props.item.concentration, props.item.concentrationUnit))

const variant = computed(() => {
  if (quantity.value || concentration.value) return 'figures'
  if (props.item.openingDate || props.item.expiryDate) return 'lifecycle'
  return 'facts'
})

/* The expiry date with its warning: colour never stands alone, `note` says the same in words. */
const expiry = computed(() => {
  const value = props.item.expiryDate
  if (!value) return null
  const days = daysUntil(value)
  const state = days == null || days > EXPIRY_WARNING_DAYS ? null : days < 0 ? 'expired' : 'soon'
  const remaining = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
  return {
    value,
    date: formatDate(value),
    note: state === 'expired' ? 'Expired' : state === 'soon' ? `Expires ${remaining}` : null,
    style: state ? EXPIRY_STYLES[state] : null
  }
})

const subtitle = computed(() => [props.item.label, props.item.slug].filter(Boolean).join(' · '))

const figures = computed(() => [
  { caption: 'Quantity', value: quantity.value, note: props.item.typeLabel },
  { caption: 'Concentration', value: concentration.value },
  { caption: 'Position', value: props.item.positionLabel, note: `in ${props.item.parentName}` },
  {
    caption: 'Expiry date',
    value: expiry.value?.date,
    note: expiry.value?.note,
    class: expiry.value?.style?.tile,
    icon: expiry.value?.style ? 'i-lucide-triangle-alert' : undefined
  }
].filter(figure => figure.value))

/* The dated points of the item's life in order, with today among them. */
const timeline = computed(() => [
  { caption: 'Arrived', at: props.item.arrivalDate },
  { caption: 'Opened', at: props.item.openingDate },
  { caption: 'Today', at: DateTime.local().toISODate(), note: getContainerStatusMeta(props.item.status).label, hollow: true },
  {
    caption: expiry.value?.note === 'Expired' ? 'Expired' : 'Expires',
    at: expiry.value?.value ?? null,
    note: expiry.value?.note === 'Expired' ? null : expiry.value?.note,
    hollow: true,
    class: expiry.value?.style?.text,
    dot: expiry.value?.style?.dot
  }
]
  .filter((point): point is typeof point & { at: string } => !!point.at)
  .sort((a, b) => a.at.localeCompare(b.at)))

/* Secondary facts under the figures or the timeline: only those with a value. */
const details = computed(() => (variant.value === 'figures'
  ? [
      { label: 'Barcode', value: props.item.barcode },
      { label: 'Lot number', value: props.item.lotNumber },
      { label: 'Arrived', value: date(props.item.arrivalDate) },
      { label: 'Opened', value: date(props.item.openingDate) }
    ]
  : [
      { label: 'Parent', value: [props.item.parentName, props.item.positionLabel].filter(Boolean).join(' · ') },
      { label: 'Barcode', value: props.item.barcode },
      { label: 'Lot number', value: props.item.lotNumber }
    ]
).filter(detail => detail.value))

const groups = computed(() => [
  {
    title: 'Content',
    facts: [
      { label: 'Quantity', value: quantity.value },
      { label: 'Concentration', value: concentration.value },
      { label: 'Lot number', value: props.item.lotNumber }
    ]
  },
  {
    title: 'Location',
    facts: [
      { label: 'Parent', value: props.item.parentName },
      { label: 'Position', value: props.item.positionLabel },
      { label: 'Barcode', value: props.item.barcode }
    ]
  },
  {
    title: 'Dates',
    facts: [
      { label: 'Arrived', value: date(props.item.arrivalDate) },
      { label: 'Opened', value: date(props.item.openingDate) },
      { label: 'Expires', value: expiry.value?.date }
    ]
  }
])
</script>

<template>
  <TableExpandedPanel
    :title="item.name"
    :subtitle="subtitle"
    :to="`/inventory/items/${encodeURIComponent(item.slug)}/details`"
    link-label="View item"
  >
    <template #icon>
      <span
        class="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
        aria-hidden="true"
      >
        <NIcon
          :name="item.typeIcon"
          class="text-2xl"
        />
      </span>
    </template>

    <div
      v-if="variant === 'figures'"
      class="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3"
    >
      <div
        v-for="figure in figures"
        :key="figure.caption"
        class="rounded-[10px] border px-4 py-3"
        :class="figure.class ?? 'border-primary-100 bg-background dark:border-primary-900'"
      >
        <p class="text-[11px] font-semibold uppercase tracking-wider">
          {{ figure.caption }}
        </p>
        <p class="mt-1 flex items-center gap-2 text-2xl font-bold">
          <NIcon
            v-if="figure.icon"
            :name="figure.icon"
            class="shrink-0 text-lg"
          />
          {{ figure.value }}
        </p>
        <p
          v-if="figure.note"
          class="mt-0.5 text-[13px]"
        >
          {{ figure.note }}
        </p>
      </div>
    </div>

    <ol
      v-else-if="variant === 'lifecycle'"
      class="flex flex-wrap gap-x-2 gap-y-4"
    >
      <li
        v-for="point in timeline"
        :key="point.caption"
        class="flex min-w-32 flex-1 flex-col gap-1.5"
        :class="point.class"
      >
        <span
          class="flex items-center gap-2"
          aria-hidden="true"
        >
          <span
            class="size-3.5 shrink-0 rounded-full border-3"
            :class="[point.dot ?? 'border-primary-700', point.hollow ? 'bg-background' : 'bg-primary-700']"
          />
          <span class="h-0.5 flex-1 bg-primary-200 dark:bg-primary-800" />
        </span>
        <span :class="UI_LABEL_STYLE">{{ point.caption }}</span>
        <span class="font-semibold">{{ formatDate(point.at) }}</span>
        <span
          v-if="point.note"
          class="text-[13px]"
        >{{ point.note }}</span>
      </li>
    </ol>

    <TableFactGroups
      v-else
      :groups="groups"
    />

    <dl
      v-if="variant !== 'facts' && details.length"
      class="flex flex-wrap gap-x-6 gap-y-1 text-[13px]"
    >
      <div
        v-for="detail in details"
        :key="detail.label"
        class="flex gap-1.5"
      >
        <dt class="text-muted">
          {{ detail.label }}
        </dt>
        <dd class="font-semibold">
          {{ detail.value }}
        </dd>
      </div>
    </dl>

    <p
      v-if="item.description"
      class="text-muted"
    >
      {{ item.description }}
    </p>

    <template #footer>
      <div
        v-if="item.projectRefs.length"
        class="flex flex-wrap items-center gap-2"
      >
        <span :class="UI_LABEL_STYLE">Projects</span>
        <NButton
          v-for="project in item.projectRefs"
          :key="project.slug"
          btn="soft-primary hover:outline-primary"
          size="xs"
          class="rounded-full"
          :label="`${project.slug} · ${project.name}`"
          :to="`/projects/details/${encodeURIComponent(project.slug)}`"
        />
      </div>
    </template>
  </TableExpandedPanel>
</template>
