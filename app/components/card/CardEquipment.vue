<script setup lang="ts">
import type { DisplayStorageEquipment } from '~~/types/inventory'
import { NLink } from '#components'
import { EQUIPMENT_FIELD_ICONS, EQUIPMENT_TYPE_LABELS, getEquipmentCapacityLabel } from '~/utils/inventory/equipment'
import { formatTemperature } from '~/utils/inventory/temperature'

const props = defineProps<{
  equipment: DisplayStorageEquipment
  roomSlug: string
}>()

const equipmentDetailPath = computed(() => `/inventory/equipment/${encodeURIComponent(props.equipment.slug)}/details`)

const cardBodyTag = computed(() => NLink)
const cardBodyBind = computed(() => ({ to: equipmentDetailPath.value }))

const { user } = useUserSession()
const isAdmin = computed(() => user.value?.isAdminClientside ?? false)

const infoFields = computed(() => [
  {
    icon: EQUIPMENT_FIELD_ICONS.identifier,
    label: 'Identifier',
    value: props.equipment.slug
  },
  {
    icon: EQUIPMENT_FIELD_ICONS.type,
    label: 'Type',
    value: EQUIPMENT_TYPE_LABELS[props.equipment.equipmentType]
  },
  {
    icon: EQUIPMENT_FIELD_ICONS.temperature,
    label: 'Temperature',
    value: formatTemperature(props.equipment.temperatureCategory, props.equipment.temperatureCelsius)
  },
  {
    icon: EQUIPMENT_FIELD_ICONS.capacity,
    label: 'Capacity',
    value: getEquipmentCapacityLabel(props.equipment)
  },
  {
    icon: EQUIPMENT_FIELD_ICONS.description,
    label: 'Description',
    value: props.equipment.description ?? '—'
  }
])
</script>

<template>
  <NCard
    card="outline-gray"
    class="h-full flex flex-col bg-background shadow-sm transition-shadow hover:shadow-md"
    :class="[UI_ACCENT_TOP, UI_HEAD_WASH]"
    :_card-content="{ class: 'flex flex-1 flex-col min-h-0' }"
  >
    <div class="flex flex-1 flex-col py-4 min-h-0">
      <component
        :is="cardBodyTag"
        v-bind="cardBodyBind"
        class="flex flex-1 flex-col min-h-0 no-underline text-inherit rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 cursor-pointer hover:bg-muted/30 -mx-1 px-1 transition-colors"
      >
        <header class="shrink-0 flex items-start justify-between gap-4">
          <div class="min-w-0">
            <p :class="UI_LABEL_STYLE">
              Storage equipment
            </p>
            <h3 class="text-xl font-semibold truncate">
              {{ equipment.name }}
            </h3>
            <p class="text-muted truncate">
              {{ equipment.label || '—' }}
            </p>
          </div>
          <div class="shrink-0 min-h-14 flex flex-col items-end justify-start">
            <NBadge
              :label="equipment.isActive ? 'Active' : 'Inactive'"
              :badge="equipment.isActive ? 'solid-success' : 'solid-gray'"
            />
          </div>
        </header>

        <NSeparator class="shrink-0 my-4" />

        <div class="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 content-start">
          <CardField
            v-for="field in infoFields"
            :key="field.label"
            compact
            :icon="field.icon"
            :label="field.label"
            :value="field.value"
            :class="field.label === 'Description' ? 'sm:col-span-2' : undefined"
          />
        </div>
      </component>

      <NSeparator class="shrink-0 my-4" />

      <footer class="shrink-0 flex flex-wrap items-center justify-end gap-2">
        <DialogMoveEquipment :equipment="equipment" />
        <DrawerInventoryEquipmentEdit
          :equipment="equipment"
          :room-slug="roomSlug"
        />
        <DialogDeleteEquipment
          v-if="isAdmin"
          :equipment="equipment"
          :room-slug="roomSlug"
        />
      </footer>
    </div>
  </NCard>
</template>
