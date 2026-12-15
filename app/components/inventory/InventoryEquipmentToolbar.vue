<script setup lang="ts">
import type { DisplayStorageEquipment } from '~~/types/inventory'

/*
 * The actions of a piece of equipment, above the tabs of every page of it. Nothing leads: there is
 * no state in which one action is the obvious next step. Delete is for admins.
 */
defineProps<{
  equipment: DisplayStorageEquipment
}>()

const { user } = useUserSession()
const isAdmin = computed(() => user.value?.isAdminClientside ?? false)
</script>

<template>
  <PageToolbar label="Equipment actions">
    <DialogMoveEquipment :equipment="equipment" />
    <DialogInventoryBarcode
      entity-kind="equipment"
      :slug="equipment.slug"
      :name="equipment.name"
      :barcode="equipment.barcode ?? null"
    />
    <DialogCloneInventoryEntity :source="{ kind: 'equipment', entity: equipment }" />
    <DrawerInventoryEquipmentEdit
      :equipment="equipment"
      :room-slug="equipment.parentRoom.slug"
    />

    <template
      v-if="isAdmin"
      #end
    >
      <DialogDeleteEquipment
        :equipment="equipment"
        :room-slug="equipment.parentRoom.slug"
      />
    </template>
  </PageToolbar>
</template>
