<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import { itemBySlugQuery, itemProjectRefsQuery } from '~/utils/queries/inventory/items'
import { ITEM_FIELD_ICONS, ITEM_TYPE_LABELS, ITEM_TYPE_ICONS } from '~/utils/inventory/item'
import { getUnplacedNotice } from '~/utils/inventory/container'
import type { DetailSection } from '~/utils/inventory/detailFields'
import { daysUntil, formatDate } from '~/utils/dates/formatting'
import { formatTemperature } from '~/utils/inventory/temperature'
import { removeItemProjectRef as useRemoveItemProjectRef } from '~/utils/mutations/inventory/items'

definePageMeta({ layout: 'private' })

const route = useRoute()
const slug = computed(() => {
  const value = route.params.slug
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
})
const { state, asyncStatus } = useQueryColada(() => itemBySlugQuery(slug.value))
const item = computed(() => state.value.status === 'success' ? state.value.data : null)
const { state: projectState } = useQueryColada(() => ({
  ...itemProjectRefsQuery(slug.value),
  enabled: (item.value?.projectRefs?.length ?? 0) > 0
}))
// Filter by the (optimistically updated) item refs: the project query is disabled once the last link is removed and would keep showing stale cards.
const projects = computed(() => {
  if (projectState.value.status !== 'success') return []
  const linked = new Set(item.value?.projectRefs?.map(ref => ref.slug))
  return projectState.value.data.filter(project => linked.has(project.projectId))
})

const { removeItemProjectRef, isLoading: isUnlinking } = useRemoveItemProjectRef()
const linkable = computed(() => item.value
  ? [{ entityKind: 'item' as const, slug: item.value.slug, name: item.value.name, projectRefs: item.value.projectRefs }]
  : [])

// Unplaced: not held by any parent (e.g. expected, disposed, consigned or marked missing).
const unplacedNotice = computed(() => item.value && !item.value.parentRef
  ? getUnplacedNotice(item.value.status, 'item')
  : null)
const parentRoute = computed(() => {
  const parent = item.value?.parentRef
  if (!parent) return null
  return parent.kind === 'equipment'
    ? `/inventory/equipment/${encodeURIComponent(parent.slug)}/details`
    : `/inventory/containers/${encodeURIComponent(parent.slug)}/details`
})
const parentIcon = computed(() => item.value?.parentRef?.kind === 'equipment'
  ? 'i-lucide-refrigerator'
  : 'i-lucide-package')

function typedValue(value: number | null, unit: string | null): string {
  return value == null ? '—' : `${value}${unit ? ` ${unit}` : ''}`
}

const EXPIRY_WARNING_DAYS = 30

const subtitle = computed(() => item.value
  ? [ITEM_TYPE_LABELS[item.value.category], item.value.label].filter(Boolean).join(' · ')
  : '')

/* The expiry date with its warning: colour never stands alone, the note says the same in words. */
const expiry = computed(() => {
  const value = item.value?.expiryDate
  if (!value) return null
  const days = daysUntil(value)
  const state = days == null || days > EXPIRY_WARNING_DAYS ? null : days < 0 ? 'expired' : 'soon'
  const remaining = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
  return {
    date: formatDate(value),
    note: state === 'expired'
      ? { text: 'Expired', tone: 'danger' as const }
      : state === 'soon' ? { text: `Expires ${remaining}`, tone: 'warning' as const } : null
  }
})

const sections = computed((): DetailSection[] => {
  const current = item.value
  if (!current) return []
  return [
    {
      title: 'Location',
      prominent: true,
      fields: [
        { icon: parentIcon.value, label: 'Stored in', value: current.parentRef ? `${current.parentRef.name} (${current.parentRef.slug})` : null, to: parentRoute.value },
        { icon: ITEM_FIELD_ICONS.position, label: 'Position', value: current.position?.label },
        { icon: ITEM_FIELD_ICONS.temperature, label: 'Temperature', value: formatTemperature(current.temperatureCategory, current.temperatureCelsius) }
      ]
    },
    {
      title: 'Identity',
      fields: [
        { icon: ITEM_FIELD_ICONS.identifier, label: 'Identifier', value: current.slug },
        { icon: ITEM_TYPE_ICONS[current.category], label: 'Type', value: ITEM_TYPE_LABELS[current.category] },
        { icon: ITEM_FIELD_ICONS.classification, label: 'Classification', value: current.classification ?? 'Uncategorized' },
        { icon: ITEM_FIELD_ICONS.barcode, label: 'Barcode', value: current.barcode },
        { icon: ITEM_FIELD_ICONS.template, label: 'Template', value: current.templateId }
      ]
    },
    {
      title: 'Content',
      fields: [
        { icon: ITEM_FIELD_ICONS.quantity, label: 'Quantity', value: typedValue(current.quantity, current.unit) },
        { icon: ITEM_FIELD_ICONS.concentration, label: 'Concentration', value: typedValue(current.concentration, current.concentrationUnit) },
        { icon: ITEM_FIELD_ICONS.lotNumber, label: 'Lot number', value: current.lotNumber }
      ]
    },
    {
      title: 'Dates',
      fields: [
        { icon: ITEM_FIELD_ICONS.arrivalDate, label: 'Arrival date', value: current.arrivalDate ? formatDate(current.arrivalDate) : null },
        { icon: ITEM_FIELD_ICONS.openingDate, label: 'Opening date', value: current.openingDate ? formatDate(current.openingDate) : null },
        { icon: ITEM_FIELD_ICONS.expiryDate, label: 'Expiry date', value: expiry.value?.date, note: expiry.value?.note }
      ]
    }
  ]
})
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      :title="item ? `${item.name} — Details` : 'Item details'"
      :description="item ? ITEM_TYPE_LABELS[item.category] : '—'"
    />

    <NAlert
      v-if="asyncStatus === 'loading'"
      alert="border-gray"
      title="Loading item..."
      description="Fetching item details."
      icon="i-lucide-loader-2"
      class="mt-6"
    />
    <NAlert
      v-else-if="state.status === 'error'"
      alert="border-error"
      title="Item could not be loaded"
      :description="state.error?.message ?? 'Something went wrong while loading item details.'"
      icon="i-lucide-alert-circle"
      class="mt-6"
    />
    <NAlert
      v-else-if="!item"
      alert="border-warning"
      title="Item not found"
      description="No item exists for the provided identifier."
      icon="i-lucide-search-x"
      class="mt-6"
    />

    <div
      v-else
      class="mt-6 space-y-6"
    >
      <InventoryItemToolbar :item="item" />
      <InventoryItemTabs />

      <InventoryDetailPanel
        :title="item.name"
        :subtitle="subtitle"
        :icon="ITEM_TYPE_ICONS[item.category]"
        :classification="item.classification"
        :status="item.status"
        :active-flags="item.activeFlags"
        :sections="sections"
        :unplaced-notice="unplacedNotice"
        :description="item.description"
        :notes="item.notes"
      />

      <InventoryDetailProjects
        :count="item.projectRefs?.length ?? 0"
        :projects="projects"
        :unlinking="isUnlinking"
        :linkable="linkable"
        @unlink="projectId => removeItemProjectRef({ itemSlug: item!.slug, projectId })"
      />

      <div class="flex justify-end">
        <NButton
          btn="ghost-gray"
          leading="i-lucide-arrow-left"
          size="sm"
          label="Back to items"
          to="/inventory/items"
        />
      </div>
    </div>
  </main>
</template>
