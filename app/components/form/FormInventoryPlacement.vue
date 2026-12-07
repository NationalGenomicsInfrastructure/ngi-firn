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
  </NCard>
</template>
