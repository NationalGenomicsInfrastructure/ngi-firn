<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import { roomTypeSchema, SciLifeLabBuildingSchema } from '~~/schemas/inventory/rooms'
import type { RoomType, SciLifeLabBuilding } from '~~/schemas/inventory/rooms'
import { allRoomsQuery } from '~/utils/queries/inventory/rooms'

definePageMeta({
  layout: 'private'
})

const ANY_VALUE = 'any'
const NO_FLOOR_VALUE = 'none'
const formatEnumLabel = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

const { state: roomsState, asyncStatus: roomsStatus } = useQueryColada(allRoomsQuery)

const isLoading = computed(() => roomsStatus.value === 'loading')
const isError = computed(() => roomsState.value.status === 'error')
const errorMessage = computed(() => {
  if (roomsState.value.status !== 'error') {
    return undefined
  }

  const message = roomsState.value.error?.message
  return message != null && message.length > 0 ? message : 'Something went wrong while loading rooms.'
})

const rooms = computed(() => roomsState.value.status === 'success' ? roomsState.value.data : [])

const filterInitialValues = {
  roomType: ANY_VALUE as typeof ANY_VALUE | RoomType,
  building: ANY_VALUE as typeof ANY_VALUE | SciLifeLabBuilding,
  floor: ANY_VALUE,
  status: 'active' as 'active' | 'inactive' | typeof ANY_VALUE
}

const { resetForm } = useForm({ initialValues: filterInitialValues })

// Bind fields explicitly so NFormField + NSelect stay in sync when filters are cleared programmatically
const { value: selectedRoomType, setValue: setRoomType } = useField<typeof ANY_VALUE | RoomType>('roomType')
const { value: selectedBuilding, setValue: setBuilding } = useField<typeof ANY_VALUE | SciLifeLabBuilding>('building')
const { value: selectedFloor, setValue: setFloor } = useField<string>('floor')
const { value: selectedStatus, setValue: setStatus } = useField<'active' | 'inactive' | typeof ANY_VALUE>('status')

// useField is undefined until NFormField mounts; treat that as "any" so all rooms show on first load
const effectiveRoomType = computed(() => selectedRoomType.value ?? ANY_VALUE)
const effectiveBuilding = computed(() => selectedBuilding.value ?? ANY_VALUE)
const effectiveFloor = computed(() => selectedFloor.value ?? ANY_VALUE)
const effectiveStatus = computed(() => selectedStatus.value ?? 'active')

const roomTypeOptions = computed(() => [
  { value: ANY_VALUE, label: 'Any room type' },
  ...roomTypeSchema.options.map(roomType => ({ value: roomType, label: formatEnumLabel(roomType) }))
])

const buildingOptions = computed(() => [
  { value: ANY_VALUE, label: 'Any building' },
  ...SciLifeLabBuildingSchema.options.map(building => ({ value: building, label: building }))
])

const statusOptions = [
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' },
  { value: ANY_VALUE, label: 'All rooms' }
]

const floorOptions = computed(() => {
  const floors = Array.from(new Set(
    rooms.value
      .map(room => room.floor)
      .filter((floor): floor is number => floor != null)
  )).sort((a, b) => a - b)

  const hasNoFloor = rooms.value.some(room => room.floor == null)
  const options = [{ value: ANY_VALUE, label: 'Any floor' }, ...floors.map(floor => ({ value: String(floor), label: `Floor ${floor}` }))]

  if (hasNoFloor) {
    options.push({ value: NO_FLOOR_VALUE, label: 'No floor set' })
  }

  return options
})

const filteredRooms = computed(() => {
  return rooms.value.filter((room) => {
    const roomTypeMatch = effectiveRoomType.value === ANY_VALUE || room.roomType === effectiveRoomType.value
    const buildingMatch = effectiveBuilding.value === ANY_VALUE || room.building === effectiveBuilding.value

    const floorMatch
      = effectiveFloor.value === ANY_VALUE
        || (effectiveFloor.value === NO_FLOOR_VALUE ? room.floor == null : String(room.floor) === effectiveFloor.value)

    const roomStatusMatch
      = effectiveStatus.value === ANY_VALUE
        || (effectiveStatus.value === 'active' ? room.isActive === true : room.isActive !== true)

    return roomTypeMatch && buildingMatch && floorMatch && roomStatusMatch
  })
})

function clearFilters() {
  resetForm({ values: filterInitialValues })
}
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Rooms"
      description="View the rooms available in the inventory system."
    />

    <NAlert
      v-if="isLoading"
      alert="border-gray"
      title="Loading rooms..."
      description="Fetching room data from the inventory database."
      icon="i-lucide-loader-2"
      class="mt-6"
    />

    <NAlert
      v-else-if="isError"
      alert="border-error"
      title="Error loading rooms"
      :description="errorMessage"
      icon="i-lucide-alert-circle"
      class="mt-6"
    />

    <NAlert
      v-else-if="rooms.length === 0"
      alert="border-warning"
      title="No rooms found"
      description="No inventory rooms are available yet."
      icon="i-lucide-building-2"
      class="mt-6"
    />

    <div
      v-else
      class="mt-6 space-y-8"
    >
      <FilterBar
        title="Filter rooms"
        :description="`Showing ${filteredRooms.length} of ${rooms.length} rooms`"
        icon="i-lucide-filter"
      >
        <template #actions>
          <NButton
            label="Clear filters"
            btn="link-primary"
            size="xs"
            @click="clearFilters"
          />
        </template>

        <div class="flex flex-wrap items-end gap-4">
          <NFormField
            name="roomType"
            label="Room type"
            :una="{ formLabel: UI_LABEL_STYLE }"
          >
            <NSelect
              :model-value="effectiveRoomType"
              :items="roomTypeOptions"
              by="value"
              @update:model-value="(v: unknown) => setRoomType((v as typeof ANY_VALUE | RoomType | null | undefined) ?? ANY_VALUE)"
            />
          </NFormField>

          <NFormField
            name="building"
            label="Building"
            :una="{ formLabel: UI_LABEL_STYLE }"
          >
            <NSelect
              :model-value="effectiveBuilding"
              :items="buildingOptions"
              by="value"
              @update:model-value="(v: unknown) => setBuilding((v as typeof ANY_VALUE | SciLifeLabBuilding | null | undefined) ?? ANY_VALUE)"
            />
          </NFormField>

          <NFormField
            name="floor"
            label="Floor"
            :una="{ formLabel: UI_LABEL_STYLE }"
          >
            <NSelect
              :model-value="effectiveFloor"
              :items="floorOptions"
              by="value"
              @update:model-value="(v: unknown) => setFloor((v as string | null | undefined) ?? ANY_VALUE)"
            />
          </NFormField>

          <NFormField
            name="status"
            label="Status"
            :una="{ formLabel: UI_LABEL_STYLE }"
          >
            <NSelect
              :model-value="effectiveStatus"
              :items="statusOptions"
              by="value"
              @update:model-value="(v: unknown) => setStatus((v as 'active' | 'inactive' | typeof ANY_VALUE | null | undefined) ?? 'active')"
            />
          </NFormField>
        </div>
      </FilterBar>

      <NAlert
        v-if="filteredRooms.length === 0"
        alert="border-warning"
        title="No matching rooms"
        description="No rooms match the selected filters."
        icon="i-lucide-filter-x"
      />

      <div
        v-else
        class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        <CardRoom
          v-for="room in filteredRooms"
          :key="room.slug"
          :room="room"
        />
        <TaskPlanningLock
          v-slot="{ locked }"
          fill
        >
          <NuxtLink
            to="/inventory/rooms/add"
            class="block h-full no-underline text-inherit group"
            :class="{ 'pointer-events-none opacity-50': locked }"
            :tabindex="locked ? -1 : undefined"
            :aria-disabled="locked || undefined"
          >
            <NCard
              card="outline-gray"
              class="h-full transition-colors group-hover:border-primary-400 dark:group-hover:border-primary-500"
              :_card-content="{ class: 'flex flex-1 flex-col min-h-0' }"
            >
              <div class="flex flex-1 flex-col items-center justify-center text-center my-20">
                <div
                  class="flex items-center justify-center size-20 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 transition-colors group-hover:bg-primary-200 dark:group-hover:bg-primary-900/60"
                >
                  <span class="flex items-center justify-center">
                    <NIcon
                      name="i-lucide-plus"
                      class="text-6xl"
                    />
                  </span>
                </div>
                <p class="text-xl font-semibold text-primary-600 dark:text-primary-400">
                  Add new room
                </p>
              </div>
            </NCard>
          </NuxtLink>
        </TaskPlanningLock>
      </div>
    </div>
  </main>
</template>
