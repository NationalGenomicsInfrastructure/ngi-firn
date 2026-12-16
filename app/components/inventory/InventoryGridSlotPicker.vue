<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import type { GridPosition } from '~~/types/inventory'
import type { ItemType } from '~~/schemas/inventory/items'
import { containerBySlugQuery, gridOccupancyQuery } from '~/utils/queries/inventory/containers'
import { batchSlotPreviewQuery } from '~/utils/queries/inventory/items'
import { useIsPlanning, usePlannedCells } from '~/composables/usePlanningSession'
import { gridLabel, type GridCoordinate } from '~/utils/inventory/grid'

/*
 * Lets the user choose a free cell of a grid container for a NEW child (Add container / Add item).
 * Renders the `no-grid` slot unless the parent is a grid container whose single grid entry accepts
 * `childKind`.
 * Leaving the selection empty keeps the server default (first free slot).
 * For a batch of items (`batchCount` > 1) the server says which slots the run will take from the chosen
 * start, and the grid shows all of them in order; the client restates no placement rule.
 */
const props = withDefaults(defineProps<{
  parentSlug: string
  parentKind: 'container' | 'equipment'
  childKind: 'container' | 'item'
  /* The item type: picks the grid that takes this type, as the server does. */
  category?: ItemType
  batchCount?: number
  size?: 'sm' | 'lg' | 'fill'
  /* The "Position in …" caption; off where the place is named right above. */
  showLabel?: boolean
}>(), {
  category: undefined,
  batchCount: 1,
  size: 'sm',
  showLabel: true
})

/* Chosen position, or null for "first free slot". */
const position = defineModel<GridPosition | null>({ default: null })

const { state: parentState } = useQueryColada(() => ({
  ...containerBySlugQuery(props.parentSlug),
  enabled: props.parentKind === 'container'
}))

const gridEntry = computed(() => {
  if (props.parentKind !== 'container' || parentState.value.status !== 'success') return null
  // With a category, the grid that takes this item type: the one the server will place into.
  const entry = parentState.value.data?.capacity?.find(e =>
    e.layout === 'grid' && (props.childKind !== 'item' || props.category == null || e.type === props.category))
  return entry?.layout === 'grid' && entry.childKind === props.childKind ? entry : null
})

/* Whether it is settled that there is no grid, as opposed to the parent still loading. */
const hasNoGrid = computed(() =>
  gridEntry.value == null && (props.parentKind === 'equipment' || parentState.value.status === 'success'))

const { state: occupancyState } = useQueryColada(() => ({
  ...gridOccupancyQuery(props.parentSlug),
  enabled: gridEntry.value != null
}))
const cells = computed(() => occupancyState.value.status === 'success' ? occupancyState.value.data : [])
const planned = usePlannedCells(() => props.parentSlug)
const isPlanning = useIsPlanning()

const selected = computed<GridCoordinate[]>({
  get: () => position.value
    ? [{ level: position.value.level ?? 1, row: position.value.row, column: position.value.column }]
    : [],
  set: (value) => {
    const [first] = value
    position.value = first
      ? { ...first, label: gridLabel(first.row, first.column, first.level) }
      : null
  }
})

/* Touch size: the text around a roomy grid grows with it. */
const big = computed(() => props.size === 'fill')
const isBatch = computed(() => props.batchCount > 1 && props.childKind === 'item' && props.category != null)
const { state: previewState } = useQueryColada(() => ({
  ...batchSlotPreviewQuery({
    parentSlug: props.parentSlug,
    category: props.category ?? 'other',
    count: props.batchCount,
    startPosition: position.value
  }),
  enabled: gridEntry.value != null && isBatch.value
}))
// Keep showing the last answer while the next one loads, so the run does not flicker on each tap.
const lastPreview = shallowRef<typeof previewState.value.data>(null)
watch(() => previewState.value.data, (data) => {
  if (data !== undefined) lastPreview.value = data
}, { immediate: true })
watch(isBatch, (on) => {
  if (!on) lastPreview.value = null
})
const preview = computed(() => isBatch.value ? lastPreview.value : null)

const run = computed<GridCoordinate[]>(() =>
  (preview.value?.positions ?? []).map(entry => ({ level: entry.level ?? 1, row: entry.row, column: entry.column })))
const runSummary = computed(() => {
  const positions = preview.value?.positions ?? []
  if (positions.length === 0) return ''
  const first = positions[0]!
  const last = positions[positions.length - 1]!
  const label = (entry: GridPosition) => entry.label ?? gridLabel(entry.row, entry.column, entry.level)
  return positions.length === 1 ? label(first) : `${label(first)} to ${label(last)}`
})
const itemsOnLevel = (level: number) => run.value.filter(entry => entry.level === level).length

const levels = computed(() => Array.from({ length: gridEntry.value?.levels ?? 1 }, (_, i) => i + 1))
</script>

<template>
  <div
    v-if="gridEntry"
    class="space-y-2"
  >
    <p
      v-if="showLabel"
      class="uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium"
      :class="big ? 'text-sm' : 'text-xs'"
    >
      Position in {{ parentSlug }}
    </p>
    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-2 mt-2"
      :class="big ? 'text-lg' : 'text-sm text-muted'"
    >
      <template v-if="position">
        <span>
          Selected slot <span class="font-bold text-success">{{ position.label }}</span>
        </span>
        <NButton
          label="Clear"
          leading="i-lucide-eraser"
          :size="big ? 'md' : 'xs'"
          btn="soft-error"
          type="button"
          @click="position = null"
        />
      </template>
      <span v-else>
        Click a free slot, or leave empty {{ isPlanning ? 'to have one picked when the task is activated' : 'to use the first free slot' }}.
      </span>
    </div>
    <template v-if="isBatch && preview">
      <p
        v-if="!preview.hasRoom"
        class="font-medium text-error"
        :class="big ? 'text-lg' : 'text-sm'"
      >
        {{ batchCount }} items do not fit from here. Choose another slot.
      </p>
      <template v-else>
        <p :class="big ? 'text-lg' : 'text-sm'">
          <span class="font-semibold text-success">{{ batchCount }} items</span> go to {{ runSummary }}, in this order.
        </p>
        <p
          v-if="preview.scattered"
          class="text-warning"
          :class="big ? 'text-lg' : 'text-sm'"
        >
          There is no free run of {{ batchCount }} slots, so the next free slots are used and the items will not sit side by side.
        </p>
      </template>
    </template>

    <NTabs
      v-if="levels.length > 1"
      default-value="level-1"
    >
      <NTabsList class="mx-auto w-fit">
        <NTabsTrigger
          v-for="level in levels"
          :key="level"
          :value="`level-${level}`"
          :class="big ? 'text-lg' : 'text-sm'"
        >
          Level {{ level }}
          <span
            v-if="itemsOnLevel(level) > 0"
            :class="`ml-1 text-success tabular-nums ${big ? 'text-lg' : 'text-sm'}`"
          >{{ itemsOnLevel(level) }}</span>
        </NTabsTrigger>
      </NTabsList>
      <NTabsContent
        v-for="level in levels"
        :key="level"
        :value="`level-${level}`"
        class="mt-3"
      >
        <InventoryCapacityGrid
          v-model:selected="selected"
          :rows="gridEntry.rows"
          :columns="gridEntry.columns"
          :level="level"
          :parent-slug="parentSlug"
          :cells="cells"
          :planned="planned"
          :highlight="run"
          :size="size"
          mode="select"
        />
      </NTabsContent>
    </NTabs>
    <InventoryCapacityGrid
      v-else
      v-model:selected="selected"
      :rows="gridEntry.rows"
      :columns="gridEntry.columns"
      :parent-slug="parentSlug"
      :cells="cells"
      :planned="planned"
      :highlight="run"
      :size="size"
      mode="select"
    />
  </div>
  <slot
    v-else-if="hasNoGrid"
    name="no-grid"
  />
</template>
