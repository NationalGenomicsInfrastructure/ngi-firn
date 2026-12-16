<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import type { GridPosition } from '~~/types/inventory'
import type { ItemType } from '~~/schemas/inventory/items'
import type { InventoryClassificationType } from '~~/schemas/inventory/metadata'
import type { TemperatureCategory } from '~~/schemas/inventory/temperature'
import type { PlacementTarget } from '~/composables/useLabRegistration'
import { containerBySlugQuery } from '~/utils/queries/inventory/containers'
import { equipmentBySlugQuery } from '~/utils/queries/inventory/equipment'
import { itemPlacementTargetsQuery } from '~/utils/queries/inventory/items'

/*
 * Where the new items go, for the lab page: scan the label of a rack, box or freezer, or let the
 * server suggest the places that can take this many items of this type. A grid then offers its slots.
 */
const props = defineProps<{
  category: ItemType
  count: number
  classification?: InventoryClassificationType
  temperatureCategory?: TemperatureCategory
}>()

const target = defineModel<PlacementTarget | null>('target', { required: true })
const position = defineModel<GridPosition | null>('position', { required: true })
const notReceived = defineModel<boolean>('notReceived', { required: true })

const { $trpc } = useNuxtApp()
const { showWarning } = useFirnToast()
const showSuggestions = ref(false)

function select(next: PlacementTarget | null) {
  target.value = next
  position.value = null
  showSuggestions.value = false
}

async function onTargetScanned(code: string, raw: string) {
  try {
    const found = await $trpc.inventory.barcodes.lookupBarcode.query({ code })
    if (!found) {
      showWarning(`"${raw}" is not in the system.`, 'Place not found')
      return
    }
    if (found.entityKind === 'item') {
      showWarning(`"${raw}" is an item. Scan a box, rack or freezer.`, 'Not a place')
      return
    }
    select({ kind: found.entityKind, slug: found.slug })
  }
  catch {
    showWarning('The label could not be looked up.', 'Place not found')
  }
}

const { state: suggestionState, asyncStatus: suggestionStatus } = useQueryColada(() => ({
  ...itemPlacementTargetsQuery({
    category: props.category,
    count: props.count,
    classification: props.classification,
    temperatureCategory: props.temperatureCategory
  }),
  enabled: showSuggestions.value
}))
const suggestions = computed(() => suggestionState.value.status === 'success' ? suggestionState.value.data : [])

const { state: containerState } = useQueryColada(() => ({
  ...containerBySlugQuery(target.value?.slug ?? ''),
  enabled: target.value?.kind === 'container'
}))
const { state: equipmentState } = useQueryColada(() => ({
  ...equipmentBySlugQuery(target.value?.slug ?? ''),
  enabled: target.value?.kind === 'equipment'
}))
const targetName = computed(() => {
  if (!target.value) return ''
  const state = target.value.kind === 'container' ? containerState.value : equipmentState.value
  return state.status === 'success' && state.data ? state.data.name : target.value.slug
})
</script>

<template>
  <div class="space-y-4">
    <div
      v-if="target"
      class="flex items-center justify-between gap-3 rounded-lg border border-primary bg-primary/10 p-4"
    >
      <span class="flex items-center gap-3 min-w-0">
        <NIcon
          :name="target.kind === 'equipment' ? 'i-lucide-refrigerator' : 'i-lucide-package'"
          class="text-2xl shrink-0"
        />
        <span class="truncate text-lg font-semibold">{{ targetName }}</span>
      </span>
      <NButton
        btn="soft-gray"
        size="lg"
        label="Change"
        @click="select(null)"
      />
    </div>

    <template v-else-if="!notReceived">
      <BarcodeInventoryScanner
        large
        clear-on-scan
        placeholder="Scan the label of the rack, box or freezer"
        @scanned="onTargetScanned"
      />
      <NButton
        btn="soft-primary"
        size="lg"
        class="w-full min-h-14"
        leading="i-lucide-map-pin-search"
        label="Suggest a place"
        @click="showSuggestions = !showSuggestions"
      />
      <template v-if="showSuggestions">
        <NAlert
          v-if="suggestionStatus === 'loading' && suggestionState.status !== 'success'"
          alert="border-gray"
          title="Looking for places..."
          icon="i-lucide-loader-2"
        />
        <NAlert
          v-else-if="suggestions.length === 0"
          alert="border-warning"
          :title="`No place fits ${count} ${count === 1 ? 'item' : 'items'}`"
          description="Try the desk view, or scan a place by hand."
          icon="i-lucide-package-x"
        />
        <div
          v-else
          class="grid grid-cols-1 gap-3"
        >
          <button
            v-for="suggestion in suggestions"
            :key="`${suggestion.kind}:${suggestion.slug}`"
            type="button"
            class="flex items-center justify-between gap-3 rounded-lg border border-base bg-background p-4 text-left min-h-14 hover:border-primary"
            @click="select({ kind: suggestion.kind, slug: suggestion.slug })"
          >
            <span class="flex items-center gap-3 min-w-0">
              <NIcon
                :name="suggestion.kind === 'equipment' ? 'i-lucide-refrigerator' : 'i-lucide-package'"
                class="text-2xl shrink-0"
              />
              <span class="truncate text-lg font-semibold">{{ suggestion.name }}</span>
            </span>
            <span
              v-if="suggestion.free != null"
              class="text-sm text-muted shrink-0"
            >{{ suggestion.free }} free</span>
          </button>
        </div>
      </template>
    </template>

    <FormInventoryPlacement
      v-if="target"
      v-model:not-received="notReceived"
      v-model:position="position"
      :parent-slug="target.slug"
      :parent-kind="target.kind"
      child-kind="item"
      :batch-count="count"
    />
    <FormFieldNotReceived
      v-else
      v-model="notReceived"
    />
  </div>
</template>
