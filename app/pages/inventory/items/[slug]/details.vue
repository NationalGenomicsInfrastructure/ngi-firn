<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import { itemBySlugQuery, itemProjectRefsQuery } from '~/utils/queries/inventory/items'
import { ITEM_FIELD_ICONS, ITEM_TYPE_LABELS, ITEM_TYPE_ICONS } from '~/utils/inventory/item'
import { getClassificationBadge, getContainerStatusMeta, getUnplacedNotice } from '~/utils/inventory/container'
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

const statusMeta = computed(() => item.value ? getContainerStatusMeta(item.value.status) : null)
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

/* The expiry date with its warning: colour never stands alone, `note` says the same in words. */
const expiry = computed(() => {
  const value = item.value?.expiryDate
  if (!value) return null
  const days = daysUntil(value)
  const state = days == null || days > EXPIRY_WARNING_DAYS ? null : days < 0 ? 'expired' : 'soon'
  const remaining = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
  return {
    date: formatDate(value),
    note: state === 'expired' ? 'Expired' : state === 'soon' ? `Expires ${remaining}` : null,
    class: state === 'expired' ? 'text-red-700 dark:text-red-300' : 'text-amber-800 dark:text-amber-300'
  }
})

interface DetailField {
  icon: string
  label: string
  value?: string | null
  /* Renders the value as a link. */
  to?: string | null
  /* Renders the value with the expiry warning. */
  expiry?: boolean
}

const sections = computed((): { title: string, prominent?: boolean, fields: DetailField[] }[] => {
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
        { icon: ITEM_FIELD_ICONS.expiryDate, label: 'Expiry date', value: expiry.value?.date, expiry: true }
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

      <CardPanel
        :title="item.name"
        :subtitle="subtitle"
      >
        <template #icon>
          <span
            class="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
            aria-hidden="true"
          >
            <NIcon
              :name="ITEM_TYPE_ICONS[item.category]"
              class="text-2xl"
            />
          </span>
        </template>

        <template #aside>
          <div class="flex flex-wrap items-center gap-2">
            <NBadge
              :label="item.classification ?? 'Uncategorized'"
              :badge="item.classification ? getClassificationBadge(item.classification) : 'soft-gray'"
            />
            <NBadge
              v-if="statusMeta"
              :label="statusMeta.label"
              :icon="statusMeta.icon"
              :badge="statusMeta.badge"
            />
          </div>
        </template>

        <div
          v-if="item.activeFlags?.length"
          class="flex flex-wrap items-center gap-2"
        >
          <span :class="UI_LABEL_STYLE">Active flags</span>
          <BadgesInventoryFlag
            v-for="flag in item.activeFlags"
            :key="flag.kind"
            :flag="flag.kind"
            :comment="flag.comment"
          />
        </div>

        <div class="flex flex-col gap-8">
          <TableFactGroup
            v-for="section in sections"
            :key="section.title"
            :title="section.title"
          >
            <div
              class="mt-4 grid gap-x-8 gap-y-5"
              :class="section.prominent ? 'grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-x-4' : 'grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]'"
            >
              <CardField
                v-for="field in section.fields"
                :key="field.label"
                :label="field.label"
                :icon="field.icon"
                :value="field.value"
                :prominent="section.prominent"
              >
                <NuxtLink
                  v-if="field.to && field.value"
                  :to="field.to"
                  class="text-primary-700 hover:underline dark:text-primary-300"
                >
                  {{ field.value }}
                </NuxtLink>
                <template v-else-if="field.expiry && expiry">
                  {{ expiry.date }}
                  <span
                    v-if="expiry.note"
                    class="ml-2 inline-flex items-center gap-1 text-sm font-semibold"
                    :class="expiry.class"
                  >
                    <NIcon
                      name="i-lucide-triangle-alert"
                      aria-hidden="true"
                    />
                    {{ expiry.note }}
                  </span>
                </template>
              </CardField>
            </div>
            <NAlert
              v-if="section.title === 'Location' && unplacedNotice"
              :alert="unplacedNotice.alert"
              :title="unplacedNotice.title"
              :icon="unplacedNotice.icon"
              class="mt-5"
            >
              <p class="text-sm">
                {{ unplacedNotice.text }}
              </p>
            </NAlert>
          </TableFactGroup>

          <TableFactGroup
            v-if="item.description"
            title="Description"
          >
            <p class="mt-3 max-w-prose whitespace-pre-line text-lg leading-relaxed">
              {{ item.description }}
            </p>
          </TableFactGroup>

          <TableFactGroup
            v-if="item.notes"
            title="Notes"
          >
            <p class="mt-3 max-w-prose whitespace-pre-line text-base leading-relaxed">
              {{ item.notes }}
            </p>
          </TableFactGroup>
        </div>
      </CardPanel>

      <section>
        <PageSectionHeading
          title="Projects"
          :meta="item.projectRefs?.length ? `${item.projectRefs.length} linked` : undefined"
          class="mb-3"
        />
        <CardPanel edge="gray">
          <p
            v-if="!item.projectRefs?.length"
            class="text-muted"
          >
            Not linked to any project.
          </p>
          <div
            v-else
            class="space-y-3"
          >
            <ProjectRefCard
              v-for="project in projects"
              :key="project.projectId"
              :project="project"
              :unlinking="isUnlinking"
              @unlink="removeItemProjectRef({ itemSlug: item.slug, projectId: project.projectId })"
            />
          </div>
          <template #footer>
            <DialogLinkProject :entities="linkable" />
          </template>
        </CardPanel>
      </section>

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
