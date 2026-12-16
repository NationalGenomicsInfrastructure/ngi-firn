<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import type { ContainerCapacityEntry } from '~~/schemas/inventory/container'
import type { AcceptedChildCapacity } from '~~/types/inventory'
import type { GridOccupancyCell } from '~~/server/crud/inventory/grid.server'
import { useGridDrag, type GridDragPayload, type GridDropDetail } from '~/composables/useGridDrag'
import { useIsPlanning, usePlannedCells } from '~/composables/usePlanningSession'
import { getChildTypeMeta } from '~/utils/inventory/item'
import { containerCapacitySummaryQuery, gridOccupancyQuery } from '~/utils/queries/inventory/containers'
import { cellKey, gridLabel, type GridCoordinate } from '~/utils/inventory/grid'
import { CAPACITY_PROGRESS, capacityStatus, type CapacityStatus } from '~/utils/inventory/container'

/*
 * Single capacity card for a container:
 *  - count layout: one tile per accepted child type (stored / capacity + bar).
 *  - grid layout:  occupancy ring on the left, interactive grid (drag to move) on the right.
 * A grid holds exactly one content type, so the grid itself is not colour-coded per type.
 */
const props = defineProps<{
  slug: string
  capacity: ContainerCapacityEntry[] | null
}>()

const { showError } = useFirnToast()
const isPlanning = useIsPlanning()
const planned = usePlannedCells(() => props.slug)
const router = useRouter()

const gridEntry = computed(() => {
  const entry = props.capacity?.find(e => e.layout === 'grid')
  return entry && entry.layout === 'grid' ? entry : null
})

const isGrid = computed(() => gridEntry.value != null)

// ---- status helpers -------------------------------------------------------

const STATUS_TEXT: Record<CapacityStatus, string> = {
  ok: 'text-success-500',
  warning: 'text-yellow-500',
  full: 'text-error-500'
}
const STATUS_LABEL: Record<CapacityStatus, string | null> = { ok: null, warning: 'Nearly full', full: 'Full' }
const STATUS_BADGE: Record<CapacityStatus, string> = { ok: 'soft-gray', warning: 'soft-warning', full: 'soft-error' }

// ---- count layout ---------------------------------------------------------

const { state: summaryState, asyncStatus: summaryStatus } = useQueryColada(() => ({
  ...containerCapacitySummaryQuery(props.slug),
  enabled: !isGrid.value
}))

const tiles = computed(() => {
  const entries: AcceptedChildCapacity[] = summaryState.value.status === 'success' ? summaryState.value.data : []
  return entries
    .map((entry) => {
      const meta = getChildTypeMeta(entry.childKind, entry.type)
      const status = capacityStatus(entry.stored + entry.reserved, entry.total)
      return {
        key: `${entry.childKind}-${entry.type}`,
        label: meta.label,
        icon: meta.icon,
        stored: entry.stored,
        total: entry.total,
        reserved: entry.reserved,
        free: entry.free,
        status,
        progress: entry.total === 0 ? 'gray' : CAPACITY_PROGRESS[status]
      }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
})

// ---- grid layout ----------------------------------------------------------

const { state: occupancyState } = useQueryColada(() => ({
  ...gridOccupancyQuery(props.slug),
  enabled: isGrid.value
}))
const cells = computed(() => occupancyState.value.status === 'success' ? occupancyState.value.data : [])
const reservedCount = computed(() => cells.value.filter(cell => cell.type === 'reserved').length)

const grid = computed(() => {
  const entry = gridEntry.value
  if (!entry) return null
  const meta = getChildTypeMeta(entry.childKind, entry.type)
  const total = entry.rows * entry.columns * entry.levels
  const percent = total > 0 ? Math.round((entry.stored / total) * 100) : 0
  return {
    label: meta.label,
    icon: meta.icon,
    rows: entry.rows,
    columns: entry.columns,
    levels: entry.levels,
    stored: entry.stored,
    total,
    reserved: reservedCount.value,
    free: Math.max(total - entry.stored - reservedCount.value, 0),
    percent,
    status: capacityStatus(entry.stored + reservedCount.value, total)
  }
})

const RING_RADIUS = 40
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
const ringDash = computed(() => {
  const g = grid.value
  const filled = g && g.total > 0 ? (g.stored / g.total) * RING_CIRCUMFERENCE : 0
  return `${filled} ${RING_CIRCUMFERENCE}`
})

const levelTabs = computed(() => {
  const g = grid.value
  if (!g) return []
  const perLevel = g.rows * g.columns
  return Array.from({ length: g.levels }, (_, i) => ({
    level: i + 1,
    stored: cells.value.filter(cell => cell.level === i + 1 && cell.type !== 'reserved').length,
    total: perLevel
  }))
})

// Cross-level moves: hovering a level tab while dragging switches to that level after a short delay.
const TAB_HOVER_DELAY_MS = 400
const activeTab = ref('level-1')
// Names need wide cells, so they are opt-in; the choice is remembered across containers.
const showNames = useLocalStorage('firn:grid-show-names', false)
const { pointer, isDragging } = useGridDrag()
let tabHoverTimer: ReturnType<typeof setTimeout> | null = null
let hoveredTab: string | null = null

function clearTabHover() {
  if (tabHoverTimer) clearTimeout(tabHoverTimer)
  tabHoverTimer = null
  hoveredTab = null
}

watch([pointer, isDragging], () => {
  if (!isDragging.value) return clearTabHover()
  const trigger = document.elementFromPoint(pointer.value.x, pointer.value.y)
    ?.closest<HTMLElement>('[data-level-tab]')
  const value = trigger?.dataset.levelTab ?? null
  if (value === hoveredTab) return
  clearTabHover()
  if (!value || value === activeTab.value) return
  hoveredTab = value
  tabHoverTimer = setTimeout(() => {
    activeTab.value = value
    clearTabHover()
  }, TAB_HOVER_DELAY_MS)
})
onBeforeUnmount(clearTabHover)

const dragPayload = ref<GridDragPayload | null>(null)
const dropTarget = ref<GridCoordinate | null>(null)
const isPlacementOpen = ref(false)

function onDrop(detail: GridDropDetail) {
  const target: GridCoordinate = { level: detail.level, row: detail.row, column: detail.column }
  const occupant = cells.value.find(cell => cellKey(cell) === cellKey(target))
  if (occupant) {
    if (occupant.type === 'reserved' || occupant.slug !== detail.payload.slug) {
      const state = occupant.type === 'reserved' ? 'reserved' : 'already occupied'
      showError(`Slot ${gridLabel(target.row, target.column, target.level)} is ${state}.`, 'Cannot move here')
    }
    return
  }
  const plan = planned.value.find(cell => cellKey(cell) === cellKey(target))
  if (plan) {
    showError(`Slot ${gridLabel(target.row, target.column, target.level)} is already planned in step ${plan.step}.`, 'Cannot plan this move')
    return
  }
  dragPayload.value = detail.payload
  dropTarget.value = target
  isPlacementOpen.value = true
}

function onOpenCell(cell: GridOccupancyCell) {
  if (!cell.slug) return
  router.push(cell.type === 'container'
    ? `/inventory/containers/${cell.slug}/details`
    : `/inventory/items/${cell.slug}/details`)
}

const isEmpty = computed(() => !props.capacity || props.capacity.length === 0)
</script>

<template>
  <NCard
    v-if="!isEmpty"
    card="outline-gray"
    class="overflow-hidden bg-white dark:bg-gray-900 border-t-6 border-t-primary-100 dark:border-t-primary-900"
    :_card-header="{ class: '!p-0 border-b border-gray-200 dark:border-gray-800' }"
    :_card-content="{ class: '!p-0' }"
  >
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-3 px-6 py-5 w-full">
        <CardHeading
          title="Occupancy and capacity"
          icon="i-lucide-package-open"
          :description="grid
            ? `${grid.levels > 1 ? `${grid.rows} × ${grid.columns} × ${grid.levels}` : `${grid.rows} × ${grid.columns}`} · ${grid.total} positions · ${grid.label}`
            : 'Capacity per type'"
        />
      </div>
    </template>

    <!-- Count layout -->
    <div
      v-if="!grid"
      class="p-6"
    >
      <p
        v-if="summaryStatus === 'loading'"
        class="text-sm text-muted"
      >
        Loading capacity…
      </p>
      <p
        v-else-if="tiles.length === 0"
        class="text-sm text-muted"
      >
        No capacity configured.
      </p>
      <div
        v-else
        class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        <div
          v-for="tile in tiles"
          :key="tile.key"
          class="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 p-4 space-y-3"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <NIcon
                :name="tile.icon"
                class="text-primary-500 shrink-0"
              />
              <span class="text-sm font-medium truncate">{{ tile.label }}</span>
            </div>
            <NBadge
              v-if="STATUS_LABEL[tile.status]"
              :label="STATUS_LABEL[tile.status]!"
              :badge="STATUS_BADGE[tile.status]"
              size="xs"
            />
          </div>
          <div class="text-2xl font-bold tabular-nums">
            {{ tile.stored }}<span class="text-base font-medium text-muted"> / {{ tile.total }}</span>
          </div>
          <NProgress
            :model-value="tile.stored"
            :max="Math.max(tile.total, 1)"
            :progress="tile.progress"
            size="sm"
          />
          <p class="text-xs text-muted">
            {{ tile.total === 0 ? 'Not accepted here' : tile.free === 0 ? 'No free space' : `${tile.free} free` }}{{ tile.reserved ? ` · ${tile.reserved} reserved` : '' }}
          </p>
        </div>
      </div>
    </div>

    <!-- Grid layout -->
    <div
      v-else
      class="flex flex-wrap"
    >
      <!-- Summary -->
      <div class="flex-1 basis-40 min-w-0 p-6 flex items-center border-r border-gray-200 dark:border-gray-800">
        <div class="flex items-center gap-5">
          <div class="relative w-36 h-36 shrink-0">
            <svg
              viewBox="0 0 96 96"
              class="w-full h-full"
              role="img"
              :aria-label="`${grid.stored} of ${grid.total} positions occupied`"
            >
              <circle
                cx="48"
                cy="48"
                :r="RING_RADIUS"
                fill="none"
                stroke="currentColor"
                stroke-width="12"
                class="text-gray-200 dark:text-gray-800"
              />
              <circle
                cx="48"
                cy="48"
                :r="RING_RADIUS"
                fill="none"
                stroke="currentColor"
                stroke-width="12"
                stroke-linecap="round"
                :stroke-dasharray="ringDash"
                transform="rotate(-90 48 48)"
                :class="STATUS_TEXT[grid.status]"
              />
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-center">
              <span class="text-md font-bold leading-none tabular-nums">{{ grid.percent }}%</span>
            </div>
          </div>
          <div class="space-y-1">
            <div class="text-3xl font-bold leading-tight tabular-nums">
              {{ grid.stored }}<span class="text-lg font-medium text-muted"> / {{ grid.total }}</span>
            </div>
            <p class="text-sm text-muted">
              positions occupied
            </p>
            <div class="flex items-center gap-2">
              <span class="text-sm font-medium">{{ grid.free }} free{{ grid.reserved ? ` · ${grid.reserved} reserved` : '' }}</span>
              <NBadge
                v-if="STATUS_LABEL[grid.status]"
                :label="STATUS_LABEL[grid.status]!"
                :badge="STATUS_BADGE[grid.status]"
                size="sm"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- Grid -->
      <div class="flex-[1.2] basis-96 min-w-0 space-y-4 p-6">
        <div class="flex items-start justify-between gap-4">
          <p class="text-muted">
            Hover a cell for its occupant. Drag an occupied cell onto a free slot to {{ isPlanning ? 'plan its move. Numbered cells are targeted by that step of your task' : 'move it' }}.
          </p>
          <label class="flex shrink-0 items-center gap-2 text-sm font-medium">
            Show names
            <NSwitch
              v-model="showNames"
              aria-label="Show the names of the stored objects in the grid"
            />
          </label>
        </div>

        <NTabs
          v-if="grid.levels > 1"
          v-model="activeTab"
        >
          <NTabsList>
            <NTabsTrigger
              v-for="tab in levelTabs"
              :key="`trigger-${tab.level}`"
              :value="`level-${tab.level}`"
              :data-level-tab="`level-${tab.level}`"
            >
              Level {{ tab.level }}
              <span class="ml-1 text-xs text-muted tabular-nums">{{ tab.stored }}/{{ tab.total }}</span>
            </NTabsTrigger>
          </NTabsList>
          <NTabsContent
            v-for="tab in levelTabs"
            :key="`content-${tab.level}`"
            :value="`level-${tab.level}`"
            class="mt-3"
          >
            <InventoryCapacityGrid
              :rows="grid.rows"
              :columns="grid.columns"
              :level="tab.level"
              :parent-slug="slug"
              :cells="cells"
              :planned="planned"
              mode="drag"
              :size="showNames ? 'fill' : 'lg'"
              :show-names="showNames"
              @drop="onDrop"
              @open="onOpenCell"
            />
          </NTabsContent>
        </NTabs>

        <InventoryCapacityGrid
          v-else
          :rows="grid.rows"
          :columns="grid.columns"
          :parent-slug="slug"
          :cells="cells"
          :planned="planned"
          mode="drag"
          :size="showNames ? 'fill' : 'lg'"
          :show-names="showNames"
          @drop="onDrop"
          @open="onOpenCell"
        />

        <InventoryGridDragGhost />
        <DialogGridPlacement
          v-model:open="isPlacementOpen"
          :payload="dragPayload"
          :parent-slug="slug"
          :position="dropTarget"
        />
      </div>
    </div>
  </NCard>
</template>
