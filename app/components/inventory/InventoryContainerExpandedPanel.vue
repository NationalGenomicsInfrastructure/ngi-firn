<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import type { ContainerCapacityEntry } from '~~/schemas/inventory/container'
import type { InventoryActiveFlag, SerializedEntityRef } from '~~/types/inventory'
import { capacityStatus, type CapacityStatus } from '~/utils/inventory/container'
import { getChildTypeMeta } from '~/utils/inventory/item'
import { containerCapacitySummaryQuery } from '~/utils/queries/inventory/containers'
import { formatDate } from '~/utils/dates/formatting'

/*
 * Expanded row of the container table: how full the container is, per accepted type, before
 * anything else. Type, classification, status and parent are left to the row itself.
 */
const props = defineProps<{
  container: {
    slug: string
    name: string
    label: string | null
    typeIcon: string
    barcode: string | null
    description: string | null
    capacity: ContainerCapacityEntry[] | null
    projectRefs: SerializedEntityRef[]
    activeFlags: InventoryActiveFlag[]
    createdAt: string
    updatedAt: string
  }
}>()

// Asked from the server rather than taken from the row's counters, which do not know about the
// slots that activated tasks have reserved.
const { state } = useQueryColada(() => ({
  ...containerCapacitySummaryQuery(props.container.slug),
  enabled: !!props.container.capacity?.length
}))

const STATUS_PROGRESS: Record<CapacityStatus, string> = { ok: 'success', warning: 'yellow', full: 'error' }

/* Always says in words what the bar shows in colour. */
function capacityNote(status: CapacityStatus, free: number, reserved: number): string {
  const space = status === 'full' ? 'Full' : status === 'warning' ? `Nearly full · ${free} free` : `${free} free`
  return reserved > 0 ? `${space} · ${reserved} reserved` : space
}

const tiles = computed(() => (state.value.data ?? [])
  .map((entry) => {
    const meta = getChildTypeMeta(entry.childKind, entry.type)
    const grid = props.container.capacity?.find(e => e.layout === 'grid' && e.childKind === entry.childKind && e.type === entry.type)
    const dimensions = grid?.layout === 'grid'
      ? [grid.rows, grid.columns, ...(grid.levels > 1 ? [grid.levels] : [])].join(' × ')
      : null
    const status = capacityStatus(entry.stored + entry.reserved, entry.total)
    return {
      key: `${entry.childKind}-${entry.type}`,
      caption: dimensions ? `${meta.label} · ${dimensions}` : meta.label,
      stored: entry.stored,
      total: entry.total,
      progress: entry.total === 0 ? 'gray' : STATUS_PROGRESS[status],
      note: capacityNote(status, entry.free, entry.reserved)
    }
  })
  .sort((a, b) => a.caption.localeCompare(b.caption)))

const subtitle = computed(() => [props.container.label, props.container.slug].filter(Boolean).join(' · '))

const facts = computed(() => [
  { label: 'Barcode', value: props.container.barcode },
  { label: 'Created', value: formatDate(props.container.createdAt) },
  { label: 'Updated', value: formatDate(props.container.updatedAt) }
])

const url = computed(() => `/inventory/containers/${encodeURIComponent(props.container.slug)}`)
</script>

<template>
  <TableExpandedPanel
    :title="container.name"
    :subtitle="subtitle"
    :to="`${url}/details`"
    link-label="View details"
  >
    <template #icon>
      <span
        class="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
        aria-hidden="true"
      >
        <NIcon
          :name="container.typeIcon"
          class="text-2xl"
        />
      </span>
    </template>

    <template #aside>
      <div
        v-if="container.activeFlags.length"
        class="flex flex-wrap gap-2"
      >
        <BadgesInventoryFlag
          v-for="flag in container.activeFlags"
          :key="flag.kind"
          :flag="flag.kind"
          :comment="flag.comment"
        />
      </div>
    </template>

    <p
      v-if="state.status === 'error'"
      class="text-error"
    >
      Could not load the occupancy.
    </p>
    <div
      v-else-if="tiles.length"
      class="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3"
    >
      <div
        v-for="tile in tiles"
        :key="tile.key"
        class="flex flex-col gap-2 rounded-[10px] border border-primary-100 bg-background px-4 py-3 dark:border-primary-900"
      >
        <p :class="UI_LABEL_STYLE">
          {{ tile.caption }}
        </p>
        <p class="text-2xl font-bold tabular-nums">
          {{ tile.stored }}<span class="text-base font-medium text-muted"> / {{ tile.total }}</span>
        </p>
        <NProgress
          :model-value="tile.stored"
          :max="Math.max(tile.total, 1)"
          :progress="tile.progress"
          size="sm"
          :aria-label="`${tile.caption}: ${tile.stored} of ${tile.total}`"
        />
        <p class="text-[13px] text-muted">
          {{ tile.note }}
        </p>
      </div>
    </div>

    <TableFactLine :facts="facts" />

    <p
      v-if="container.description"
      class="text-muted"
    >
      {{ container.description }}
    </p>

    <template #footer>
      <ProjectLinkChips :projects="container.projectRefs" />
    </template>

    <template #actions>
      <NButton
        btn="solid-primary"
        size="sm"
        leading="i-lucide-package-open"
        label="View contents"
        :to="`${url}/contents`"
      />
      <NButton
        btn="outline-primary"
        size="sm"
        leading="i-lucide-clipboard-clock"
        label="View action log"
        :to="`${url}/log`"
      />
    </template>
  </TableExpandedPanel>
</template>
