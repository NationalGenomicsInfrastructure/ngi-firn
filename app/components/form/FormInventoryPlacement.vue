<script setup lang="ts">
import { useIsPlanning } from '~/composables/usePlanningSession'
import type { GridPosition } from '~~/types/inventory'
import type { ItemType } from '~~/schemas/inventory/items'

/*
 * The placement page of the add steppers: whether the new object is here at all and, in a grid
 * parent, which slot it goes into.
 */
withDefaults(defineProps<{
  parentSlug: string
  parentKind: 'container' | 'equipment'
  childKind: 'container' | 'item'
  /* The item type, so the grid that takes it is shown and a batch can be previewed. */
  category?: ItemType
  /* More than one: a batch, where the chosen slot is the first of a run. */
  batchCount?: number
  /* Grid cell size; 'fill' for touch screens. */
  size?: 'sm' | 'lg' | 'fill'
  /* Without the card's own title and description and the grid's label, for pages that already name the place. */
  compact?: boolean
  /* Offer "not received yet". Off where the objects are physically at hand. */
  allowNotReceived?: boolean
}>(), {
  category: undefined,
  batchCount: 1,
  size: 'sm',
  compact: false,
  allowNotReceived: true
})

const notReceived = defineModel<boolean>('notReceived', { default: false })
/* Chosen slot, or null to have one picked. */
const position = defineModel<GridPosition | null>('position', { required: true })
const isPlanning = useIsPlanning()
</script>

<template>
  <NCard
    :title="compact ? undefined : 'Placement'"
    :description="compact ? undefined : 'Select the object\'s future spot in the grid if it has already arrived.'"
    card="outline-gray"
    :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
  >
    <FormFieldNotReceived
      v-if="allowNotReceived"
      v-model="notReceived"
    />

    <InventoryGridSlotPicker
      v-if="isPlanning || !notReceived"
      v-model="position"
      :parent-slug="parentSlug"
      :parent-kind="parentKind"
      :child-kind="childKind"
      :category="category"
      :batch-count="batchCount"
      :size="size"
      :show-label="!compact"
    >
      <template #no-grid>
        <p class="text-sm text-muted">
          There is no slot to choose in {{ parentSlug }}.
        </p>
      </template>
    </InventoryGridSlotPicker>
    <p
      v-if="batchCount > 1 && (isPlanning || !notReceived)"
      class="text-sm text-muted"
    >
      The items are kept together: the chosen slot is the first one, and the others follow row by row.
    </p>
  </NCard>
</template>
