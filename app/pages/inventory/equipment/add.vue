<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import { roomBySlugQuery } from '~/utils/queries/inventory/rooms'
import { ROOM_CHOICE_OPTIONS, type RoomChoice } from '~/utils/inventory/location'

definePageMeta({
  layout: 'private'
})

const selectedSlug = ref<string | null>(null)
const roomChoice = ref<RoomChoice>('existing')

const { state: roomState, asyncStatus: roomStatus } = useQueryColada(
  () => ({
    ...roomBySlugQuery(selectedSlug.value ?? ''),
    enabled: selectedSlug.value != null && selectedSlug.value.length > 0
  })
)

const isLoading = computed(() => roomStatus.value === 'loading')
const isError = computed(() => roomState.value.status === 'error')
const errorMessage = computed(() => {
  if (roomState.value.status !== 'error') {
    return undefined
  }

  const message = roomState.value.error?.message
  return message != null && message.length > 0 ? message : 'Something went wrong while loading room details.'
})

const room = computed(() => roomState.value.status === 'success' ? roomState.value.data : null)
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-8 lg:px-8 sm:px-6">
    <div class="mb-6 flex items-center gap-3">
      <NButton
        btn="ghost-gray"
        leading="i-lucide-arrow-left"
        size="sm"
        label="Back to equipment"
        to="/inventory/equipment"
      />
    </div>
    <PageTitle
      title="Add equipment to room"
    />

    <FilterBar
      title="Which room is the equipment in?"
      description="Equipment always belongs to a room."
      icon="i-lucide-map-pin"
    >
      <template #body>
        <FormFieldOptionCards
          v-model="roomChoice"
          :options="ROOM_CHOICE_OPTIONS"
          aria-label="Which room"
        />
      </template>

      <div
        v-if="roomChoice === 'existing'"
        class="flex max-w-xl flex-col gap-1"
      >
        <FilterLabel>Room</FilterLabel>
        <SelectRoom v-model="selectedSlug" />
      </div>
      <div
        v-else
        class="flex flex-wrap items-center gap-3"
      >
        <TaskPlanningLock v-slot="{ locked }">
          <NButton
            leading="i-lucide-building-2"
            btn="soft-primary hover:outline-primary"
            size="sm"
            :to="locked ? undefined : '/inventory/rooms/add'"
            :disabled="locked"
          >
            Create a new room
          </NButton>
        </TaskPlanningLock>
        <p class="text-sm text-muted">
          Register the room first, then come back to add the equipment to it.
        </p>
      </div>
    </FilterBar>

    <NAlert
      v-if="selectedSlug && isLoading"
      alert="border-gray"
      title="Loading room..."
      description="Fetching room details from the inventory database."
      icon="i-lucide-loader-2"
      class="mt-6"
    />

    <NAlert
      v-else-if="selectedSlug && isError"
      alert="border-error"
      title="Error loading room"
      :description="errorMessage"
      icon="i-lucide-alert-circle"
      class="mt-6"
    />

    <NAlert
      v-else-if="selectedSlug && room == null"
      alert="border-warning"
      title="Room not found"
      description="No room exists for the provided identifier."
      icon="i-lucide-search-x"
      class="mt-6"
    />

    <div
      v-if="room"
      class="mt-6 space-y-6"
    >
      <InventoryRoomEquipmentSection :room="room" />

      <div class="flex justify-end mt-4">
        <NButton
          btn="ghost-gray"
          leading="i-lucide-arrow-left"
          size="sm"
          label="Back to equipment"
          to="/inventory/equipment"
        />
      </div>
    </div>
  </main>
</template>
