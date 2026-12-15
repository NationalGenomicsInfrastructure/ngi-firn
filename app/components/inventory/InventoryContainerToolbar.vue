<script setup lang="ts">
import type { DisplayContainer } from '~~/types/inventory'
import { getContainerStatusMeta } from '~/utils/inventory/container'
import { isPlacedStatus, placementActionFor } from '~~/schemas/inventory/metadata'

/*
 * The actions of a container, above the tabs of every page of the container. Locate (or store) leads when
 * the container is not placed; Move stays visible but disabled until it is. Delete is for admins.
 */
const props = defineProps<{
  container: DisplayContainer
}>()

const { user } = useUserSession()
const isAdmin = computed(() => user.value?.isAdminClientside ?? false)

// Lost and expected containers can be stored; stored ones can be moved.
const canStore = computed(() => placementActionFor(props.container.status) !== null)
const canMove = computed(() => isPlacedStatus(props.container.status))
/* Why Move is offered but refused: only stored things have a place to move from. */
const moveReason = computed(() => canMove.value
  ? null
  : `Move is unavailable while the container is ${getContainerStatusMeta(props.container.status).label.toLowerCase()}: it is not stored in a parent.`)
</script>

<template>
  <div>
    <PageToolbar label="Container actions">
      <template
        v-if="canStore"
        #lead
      >
        <DialogLocateContainers
          lead
          :containers="[container]"
        />
      </template>

      <DialogMoveContainer
        :container="container"
        :disabled="!canMove"
      />
      <DialogAlterContainers :containers="[container]" />
      <DialogInventoryBarcode
        entity-kind="container"
        :slug="container.slug"
        :name="container.name"
        :barcode="container.barcode ?? null"
      />
      <DialogCloneInventoryEntity
        v-if="container.parentRef"
        :source="{ kind: 'container', entity: container }"
      />
      <DrawerInventoryContainerEdit :container="container" />

      <template
        v-if="isAdmin"
        #end
      >
        <DialogDeleteContainer :containers="[container]" />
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
