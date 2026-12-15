<script setup lang="ts">
import type { DisplayInventoryItem } from '~~/types/inventory'
import { getContainerStatusMeta } from '~/utils/inventory/container'
import { isPlacedStatus, placementActionFor } from '~~/schemas/inventory/metadata'

/*
 * The actions of an item, above the tabs of every page of the item. Locate (or store) leads when
 * the item is not placed; Move stays visible but disabled until it is. Delete is for admins.
 */
const props = defineProps<{
  item: DisplayInventoryItem
}>()

const { user } = useUserSession()
const isAdmin = computed(() => user.value?.isAdminClientside ?? false)

// Lost and expected items can be stored; stored ones can be moved.
const canStore = computed(() => placementActionFor(props.item.status) !== null)
const canMove = computed(() => isPlacedStatus(props.item.status))
/* Why Move is offered but refused: only stored things have a place to move from. */
const moveReason = computed(() => canMove.value
  ? null
  : `Move is unavailable while the item is ${getContainerStatusMeta(props.item.status).label.toLowerCase()}: it is not stored in a parent.`)
</script>

<template>
  <div>
    <PageToolbar label="Item actions">
      <template
        v-if="canStore"
        #lead
      >
        <DialogLocateItems
          lead
          :items="[item]"
        />
      </template>

      <DialogMoveItems
        :items="[item]"
        :disabled="!canMove"
      />
      <DialogAlterItems :items="[item]" />
      <DialogInventoryBarcode
        entity-kind="item"
        :slug="item.slug"
        :name="item.name"
        :barcode="item.barcode ?? null"
      />
      <DialogCloneInventoryEntity
        v-if="item.parentRef"
        :source="{ kind: 'item', entity: item }"
      />
      <DrawerInventoryItemEdit :item="item" />

      <template
        v-if="isAdmin"
        #end
      >
        <DialogDeleteItem :items="[item]" />
      </template>
    </PageToolbar>
    <p
      v-if="moveReason"
      class="ml-2 mt-1.5 text-xs text-muted"
    >
      {{ moveReason }}
    </p>
  </div>
</template>
