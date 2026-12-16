<script setup lang="ts">
import type { GridOccupancyCell } from '~~/server/crud/inventory/grid.server'
import type { GridDropDetail } from '~/composables/useGridDrag'
import { useGridDrag } from '~/composables/useGridDrag'
import type { PlannedCell } from '~/utils/tasks/planning'
import { cellKey, gridLabel, rowToLetters, sameCell, type GridCoordinate } from '~/utils/inventory/grid'

/*
 * One level of a positional grid.
 *  - view:   read-only, hover tooltips.
 *  - drag:   occupied cells can be dragged (pointer events, mouse + touch) and any cell is a drop target.
 *  - select: free cells can be toggled (click) to choose a position, e.g. when creating a child.
 * While a task is planned, the cells it already targets show the step number and cannot be picked.
 * `highlight` tints the slots of a batch in order (1..N) without making them clickable, and
 * `showNames` prints the occupant's name in its cell.
 */
const props = withDefaults(defineProps<{
  rows: number
  columns: number
  level?: number
  /* Slug of the grid container; scopes drops and identifies the drag source. */
  parentSlug: string
  cells: GridOccupancyCell[]
  /* Cells targeted by steps of the task being planned. */
  planned?: PlannedCell[]
  mode?: 'view' | 'drag' | 'select'
  /* Select mode: how many cells may be selected at once (1 behaves like a radio group). */
  maxSelect?: number
  /* 'lg' renders roomier cells (card view); 'sm' is the compact default; 'fill' stretches the cells to the available width, for touch use. */
  size?: 'sm' | 'lg' | 'fill'
  /* Slots shown as one run, in order, e.g. where a batch of new items will go. */
  highlight?: GridCoordinate[]
  /* Print the name of the occupant in its cell. Needs wide cells, so it implies the 'fill' size. */
  showNames?: boolean
}>(), {
  level: 1,
  planned: () => [],
  mode: 'view',
  maxSelect: 1,
  size: 'sm',
  highlight: () => [],
  showNames: false
})

const fill = computed(() => props.size === 'fill' || props.showNames)
const lg = computed(() => props.size === 'lg')

/*
 * Cell and header sizes. Fixed sizes keep the compact grids as they were. `fill` grows the cells with the
 * available width, but only up to a maximum, so a small grid does not balloon; what is left over is
 * split evenly to both sides, which centres the grid. Names get wider, shorter cells that wrap the name.
 */
const FILL_CELL = { min: '2.5rem', max: '4rem' }
const NAME_CELL = { min: '5rem', max: '7rem' }
const gridStyle = computed(() => {
  if (fill.value) {
    const cell = props.showNames ? NAME_CELL : FILL_CELL
    return {
      gridTemplateColumns: `2.25rem repeat(${props.columns}, minmax(${cell.min}, ${cell.max}))`,
      justifyContent: 'center'
    }
  }
  return { gridTemplateColumns: `${lg.value ? '1.75rem' : '1.5rem'} repeat(${props.columns}, ${lg.value ? '2.5rem' : '1.5rem'})` }
})

const emit = defineEmits<{
  drop: [detail: GridDropDetail]
  open: [cell: GridOccupancyCell]
}>()

const selected = defineModel<GridCoordinate[]>('selected', { default: () => [] })

const { startDrag, isDragging, overCell, payload } = useGridDrag()

const occupantByKey = computed(() => {
  const map = new Map<string, GridOccupancyCell>()
  for (const cell of props.cells) {
    if (cell.level === props.level) map.set(cellKey(cell), cell)
  }
  return map
})

const rowNumbers = computed(() => Array.from({ length: props.rows }, (_, i) => i + 1))
const colNumbers = computed(() => Array.from({ length: props.columns }, (_, i) => i + 1))

function coordinate(row: number, column: number): GridCoordinate {
  return { level: props.level, row, column }
}

function occupantAt(row: number, column: number) {
  return occupantByKey.value.get(cellKey(coordinate(row, column)))
}

function plannedAt(row: number, column: number) {
  const target = coordinate(row, column)
  return props.planned.find(cell => sameCell(cell, target))
}

function isSelected(row: number, column: number) {
  const target = coordinate(row, column)
  return selected.value.some(entry => sameCell(entry, target))
}

/* 1-based place of a cell in the highlighted run, or 0 when it is not part of it. */
function runOrder(row: number, column: number) {
  const target = coordinate(row, column)
  return props.highlight.findIndex(entry => sameCell(entry, target)) + 1
}

function cellLabel(row: number, column: number): string {
  const plan = plannedAt(row, column)
  if (plan && !occupantAt(row, column)) return String(plan.step)
  const order = runOrder(row, column)
  if (order > 0 && props.highlight.length > 1) return String(order)
  const occupant = occupantAt(row, column)
  if (props.showNames && occupant && occupant.type !== 'reserved') return occupant.name ?? ''
  return ''
}

function labelClass(row: number, column: number): string {
  const occupied = occupantAt(row, column) != null
  const size = fill.value ? 'text-xl sm:text-2xl' : lg.value ? 'text-xs' : 'text-[9px]'
  if (plannedAt(row, column) && !occupied) return `tabular-nums text-amber-900 dark:text-amber-100 ${size}`
  if (isSelected(row, column)) return `tabular-nums text-white ${size}`
  if (!occupied && runOrder(row, column) > 0) return `tabular-nums text-success-900 dark:text-success-100 ${size}`
  // An occupant's name: smaller than the numbers, white on the occupied fill.
  return 'px-0.5 text-white text-xs leading-tight'
}

function isDropHover(row: number, column: number) {
  const over = overCell.value
  return isDragging.value && over != null && over.gridId === props.parentSlug
    && sameCell(over, coordinate(row, column))
}

function tooltip(row: number, column: number): string {
  const label = gridLabel(row, column, props.level)
  const occupant = occupantAt(row, column)
  const plan = plannedAt(row, column)
  if (plan && !occupant) return `${label} — planned in step ${plan.step}`
  if (!occupant) return `${label} — free`
  if (occupant.type === 'reserved') return `${label} — reserved`
  const kind = occupant.type === 'container' ? 'container' : 'item'
  return `${label} — ${occupant.name ?? 'unnamed'} (${kind})`
}

function onPointerDown(event: PointerEvent, row: number, column: number) {
  if (props.mode !== 'drag') return
  const occupant = occupantAt(row, column)
  if (!occupant?.slug) return
  startDrag(event, {
    kind: occupant.type === 'container' ? 'container' : 'item',
    slug: occupant.slug,
    label: occupant.name ?? occupant.slug,
    fromParentSlug: props.parentSlug
  })
}

function onClick(row: number, column: number) {
  const occupant = occupantAt(row, column)
  if (props.mode === 'select') {
    if (occupant || plannedAt(row, column)) return
    const target = coordinate(row, column)
    if (isSelected(row, column)) {
      selected.value = selected.value.filter(entry => !sameCell(entry, target))
    }
    else if (props.maxSelect <= 1) {
      selected.value = [target]
    }
    else if (selected.value.length < props.maxSelect) {
      selected.value = [...selected.value, target]
    }
    return
  }
  if (occupant) emit('open', occupant)
}

function onGridDrop(event: Event) {
  const detail = (event as CustomEvent<GridDropDetail>).detail
  if (props.mode !== 'drag' || detail.gridId !== props.parentSlug) return
  emit('drop', detail)
}

function cellClass(row: number, column: number): string {
  const occupied = occupantAt(row, column) != null
  if (isSelected(row, column)) return 'bg-success-500 border-success-600 ring-2 ring-success-300'
  if (!occupied && runOrder(row, column) > 0) return 'bg-success-200 dark:bg-success-900 border-dashed border-success-500'
  if (isDropHover(row, column)) {
    return occupied || plannedAt(row, column)
      ? 'bg-error-400 border-error-600'
      : 'bg-success-300 border-success-600 ring-2 ring-success-400'
  }
  if (occupantAt(row, column)?.type === 'reserved') {
    return 'bg-primary-200 dark:bg-primary-900 border-dashed border-primary-400 dark:border-primary-600'
  }
  if (occupied) {
    return payload.value?.slug === occupantAt(row, column)?.slug && isDragging.value
      ? 'bg-primary-300 border-primary-400 opacity-50'
      : 'bg-primary-500 dark:bg-primary-600 border-primary-600 dark:border-primary-500'
  }
  if (plannedAt(row, column)) return 'bg-amber-100 dark:bg-amber-950 border-dashed border-amber-500'
  return 'bg-transparent border-primary-200 dark:border-primary-800'
}

function cursorClass(row: number, column: number): string {
  const occupant = occupantAt(row, column)
  if (occupant?.type === 'reserved') return ''
  const occupied = occupant != null
  if (props.mode === 'drag' && occupied) return 'cursor-grab touch-none'
  if (props.mode === 'select' && !occupied) return plannedAt(row, column) ? 'cursor-not-allowed' : 'cursor-pointer'
  if (occupied && props.mode !== 'view') return 'cursor-pointer'
  return ''
}
</script>

<template>
  <div class="overflow-x-auto">
    <div
      class="select-none"
      :class="fill ? 'grid w-full' : 'inline-grid'"
      :style="gridStyle"
    >
      <!-- Column header -->
      <div :class="fill ? 'h-8' : lg ? 'h-6' : 'h-5'" />
      <div
        v-for="col in colNumbers"
        :key="`col-${col}`"
        class="flex items-center justify-center font-medium text-muted tabular-nums"
        :class="fill ? 'h-8 text-base sm:text-lg' : lg ? 'h-6 text-xs' : 'h-5 text-[10px]'"
      >
        {{ col }}
      </div>

      <!-- Grid rows -->
      <template
        v-for="row in rowNumbers"
        :key="`row-${row}`"
      >
        <div
          class="flex items-center justify-center font-medium text-muted"
          :class="fill ? 'text-base sm:text-lg' : lg ? 'text-xs' : 'text-[10px]'"
        >
          {{ rowToLetters(row) }}
        </div>
        <div
          v-for="col in colNumbers"
          :key="`cell-${row}-${col}`"
          :class="[showNames ? 'h-14 p-1' : fill ? 'aspect-square p-1' : lg ? 'h-10 p-1' : 'h-6 p-0.5']"
          data-grid-cell
          :data-grid-id="parentSlug"
          :data-level="level"
          :data-row="row"
          :data-column="col"
          @grid-drop="onGridDrop"
        >
          <NTooltip :content="tooltip(row, col)">
            <div
              class="w-full h-full border transition-colors overflow-hidden"
              :class="[lg || fill ? 'rounded-md' : 'rounded-sm', cellClass(row, col), cursorClass(row, col)]"
              :role="mode === 'select' ? 'checkbox' : undefined"
              :aria-checked="mode === 'select' ? isSelected(row, col) : undefined"
              :aria-label="tooltip(row, col)"
              @pointerdown="onPointerDown($event, row, col)"
              @click="onClick(row, col)"
            >
              <span
                v-if="cellLabel(row, col)"
                class="flex h-full items-center justify-center text-center font-semibold leading-tight"
                :class="labelClass(row, col)"
              >
                <span :class="showNames && occupantAt(row, col) && !plannedAt(row, col) ? 'line-clamp-3 break-words hyphens-auto' : ''">{{ cellLabel(row, col) }}</span>
              </span>
            </div>
          </NTooltip>
        </div>
      </template>
    </div>
  </div>
</template>
