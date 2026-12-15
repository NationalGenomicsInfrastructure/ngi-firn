<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import {
  equipmentBySlugQuery
} from '~/utils/queries/inventory/equipment'
import { EQUIPMENT_FIELD_ICONS, EQUIPMENT_TYPE_LABELS, getEquipmentCapacityLabel } from '~/utils/inventory/equipment'
import type { DetailSection } from '~/utils/inventory/detailFields'
import { formatTemperature } from '~/utils/inventory/temperature'

definePageMeta({
  layout: 'private'
})

const route = useRoute()
const slug = computed(() => {
  const value = route.params.slug
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
})

const { state: equipmentState, asyncStatus: equipmentStatus } = useQueryColada(
  () => equipmentBySlugQuery(slug.value)
)

const isLoading = computed(() => equipmentStatus.value === 'loading')
const isError = computed(() => equipmentState.value.status === 'error')

const errorMessage = computed(() => {
  if (equipmentState.value.status !== 'error') {
    return undefined
  }

  const message = equipmentState.value.error?.message
  return message != null && message.length > 0 ? message : 'Something went wrong while loading equipment details.'
})

const equipment = computed(() =>
  equipmentState.value.status === 'success' ? equipmentState.value.data : null
)

const parentRoomRoute = computed(() =>
  equipment.value ? `/inventory/rooms/${encodeURIComponent(equipment.value.parentRoom.slug)}` : '/inventory/rooms'
)

const equipmentTypeLabel = computed(() =>
  equipment.value ? EQUIPMENT_TYPE_LABELS[equipment.value.equipmentType] : '—'
)

const subtitle = computed(() => ['Storage equipment', equipment.value?.label].filter(Boolean).join(' · '))

const sections = computed((): DetailSection[] => {
  const current = equipment.value
  if (!current) return []
  return [
    {
      title: 'Location',
      prominent: true,
      fields: [
        { icon: EQUIPMENT_FIELD_ICONS.room, label: 'Assigned to room', value: `${current.parentRoom.name} (${current.parentRoom.slug})`, to: parentRoomRoute.value },
        { icon: EQUIPMENT_FIELD_ICONS.temperature, label: 'Temperature', value: formatTemperature(current.temperatureCategory, current.temperatureCelsius) }
      ]
    },
    {
      title: 'Identity',
      fields: [
        { icon: EQUIPMENT_FIELD_ICONS.identifier, label: 'Identifier', value: current.slug },
        { icon: EQUIPMENT_FIELD_ICONS.type, label: 'Type', value: equipmentTypeLabel.value },
        { icon: EQUIPMENT_FIELD_ICONS.barcode, label: 'Barcode', value: current.barcode },
        { icon: EQUIPMENT_FIELD_ICONS.capacity, label: 'Capacity', value: getEquipmentCapacityLabel(current) }
      ]
    },
    {
      title: 'Hardware',
      fields: [
        { icon: EQUIPMENT_FIELD_ICONS.manufacturer, label: 'Manufacturer', value: current.manufacturer },
        { icon: EQUIPMENT_FIELD_ICONS.model, label: 'Model', value: current.model },
        { icon: EQUIPMENT_FIELD_ICONS.serialNumber, label: 'Serial number', value: current.serialNumber }
      ]
    }
  ]
})
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-8 lg:px-8 sm:px-6">
    <NButton
      btn="ghost-gray"
      leading="i-lucide-arrow-left"
      size="sm"
      label="Back to equipment list"
      to="/inventory/equipment"
    />
    <PageTitle
      :title="equipment ? `${equipment.name} — Details` : 'Equipment details'"
      :description="equipmentTypeLabel"
    />

    <NAlert
      v-if="isLoading"
      alert="border-gray"
      title="Loading equipment..."
      description="Fetching storage equipment details."
      icon="i-lucide-loader-2"
      class="mt-6"
    />

    <NAlert
      v-else-if="isError"
      alert="border-error"
      title="Error loading equipment"
      :description="errorMessage"
      icon="i-lucide-alert-circle"
      class="mt-6"
    />

    <NAlert
      v-else-if="equipment == null"
      alert="border-warning"
      title="Equipment not found"
      description="No storage equipment exists for the provided identifier."
      icon="i-lucide-search-x"
      class="mt-6"
    />

    <div
      v-else
      class="mt-6 space-y-6"
    >
      <InventoryEquipmentToolbar :equipment="equipment" />
      <InventoryEquipmentTabs />

      <InventoryDetailPanel
        :title="equipment.name"
        :subtitle="subtitle"
        icon="i-lucide-shelving-unit"
        :sections="sections"
        :description="equipment.description"
      >
        <template #badges>
          <NBadge
            :label="equipment.isActive ? 'Active' : 'Inactive'"
            :badge="equipment.isActive ? 'solid-success' : 'solid-gray'"
          />
        </template>

        <TableFactGroup title="Capacity">
          <InventoryEquipmentCapacityIndicator
            class="mt-4"
            :capacity="equipment.capacity"
            :item-capacity="equipment.itemCapacity"
          />
        </TableFactGroup>
      </InventoryDetailPanel>

      <div class="flex justify-end mt-4">
        <NButton
          btn="ghost-gray"
          leading="i-lucide-arrow-left"
          size="sm"
          label="Back to equipment list"
          to="/inventory/equipment"
        />
      </div>
    </div>
  </main>
</template>
