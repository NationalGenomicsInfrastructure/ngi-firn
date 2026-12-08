<script setup lang="ts">
import { useIsPlanning } from '~/composables/usePlanningSession'
import type { GridPosition } from '~~/types/inventory'

/*
 * The placement page of the add steppers: whether the new object is here at all and, in a grid
 * parent, which slot it goes into.
 */
defineProps<{
  parentSlug: string
  parentKind: 'container' | 'equipment'
  childKind: 'container' | 'item'
  /* More than one: a batch, where the chosen slot is the first of a run. */
  batchCount?: number
}>()

const notReceived = defineModel<boolean>('notReceived', { required: true })
/* Chosen slot, or null to have one picked. */
const position = defineModel<GridPosition | null>('position', { required: true })
const isPlanning = useIsPlanning()
</script>

<template>
  <NCard
    title="Placement"
    description="Select the object's future spot in the grid if it has already arrived."
    card="outline-gray"
    :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
  >
    <FormFieldNotReceived v-model="notReceived" />

    <InventoryGridSlotPicker
      v-if="isPlanning || !notReceived"
      v-model="position"
      :parent-slug="parentSlug"
      :parent-kind="parentKind"
      :child-kind="childKind"
    >
      <template #no-grid>
        <p class="text-sm text-muted">
          There is no slot to choose in {{ parentSlug }}.
        </p>
      </template>
    </InventoryGridSlotPicker>
    <p
      v-if="(batchCount ?? 1) > 1 && (isPlanning || !notReceived)"
      class="text-sm text-muted"
    >
      The {{ batchCount }} items are kept together: the chosen slot is the first one, and the others follow
      row by row. Without a choice, the first free run of {{ batchCount }} slots is used.
    </p>
  </NCard>
</template>
