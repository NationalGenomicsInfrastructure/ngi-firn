<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import type { ItemType } from '~~/schemas/inventory/items'
import type { InventoryClassificationType } from '~~/schemas/inventory/metadata'
import type { TemperatureCategory } from '~~/schemas/inventory/temperature'
import { MAX_ITEM_BATCH_SIZE } from '~~/schemas/inventory/items'
import { useIsPlanning } from '~/composables/usePlanningSession'
import { EQUIPMENT_FORM_LABEL_STYLE, type SelectOption } from '~/utils/inventory/equipment'
import { CONTAINER_CLASSIFICATION_OPTIONS, resolveClassificationFromSelect } from '~/utils/inventory/container'
import { ITEM_TYPE_OPTIONS, resolveItemTypeFromSelect } from '~/utils/inventory/item'
import { moveTargetOption } from '~/utils/inventory/moveTarget'
import { itemPlacementTargetsQuery } from '~/utils/queries/inventory/items'
import { TEMPERATURE_CATEGORY_OPTIONS, resolveTemperatureCategoryFromSelect } from '~/utils/inventory/temperature'

/*
 * What the user wants to store, asked before where: the finder turns it into the parents that can take
 * it. The temperature numeric only counts for the `other` category, like everywhere else.
 */
export interface ItemPlacementCriteria {
  category: ItemType | null
  classification: InventoryClassificationType | undefined
  temperatureCategory: TemperatureCategory | undefined
  temperatureCelsius: number | undefined
  count: number
}

/*
 * The first half of /inventory/items/add: criteria in, a list of suitable equipment and containers
 * out. Choosing one yields the encoded `<kind>:<slug>` of SelectMoveTarget. The server filters by item
 * type, temperature and free capacity for the count; classification only ranks the list.
 */
const criteria = defineModel<ItemPlacementCriteria>('criteria', { required: true })
const target = defineModel<string | undefined>('target')

const isPlanning = useIsPlanning()

const ANY = 'any'
const classificationOptions: SelectOption<string>[] = [{ value: ANY, label: 'Any classification' }, ...CONTAINER_CLASSIFICATION_OPTIONS]
const temperatureOptions: SelectOption<string>[] = [{ value: ANY, label: 'Any temperature' }, ...TEMPERATURE_CATEGORY_OPTIONS]

function patch(update: Partial<ItemPlacementCriteria>) {
  criteria.value = { ...criteria.value, ...update }
}

function onCategoryUpdate(value: unknown) {
  patch({ category: resolveItemTypeFromSelect(value) })
}

function onClassificationUpdate(value: unknown) {
  patch({ classification: resolveClassificationFromSelect(value) ?? undefined })
}

function onTemperatureUpdate(value: unknown) {
  const resolved = resolveTemperatureCategoryFromSelect(value) ?? undefined
  patch({ temperatureCategory: resolved, temperatureCelsius: resolved === 'other' ? criteria.value.temperatureCelsius : undefined })
}

function onTemperatureCelsiusUpdate(value: unknown) {
  const parsed = value === '' || value == null ? Number.NaN : Number(value)
  patch({ temperatureCelsius: Number.isFinite(parsed) ? parsed : undefined })
}

function onCountUpdate(value: unknown) {
  const parsed = Math.trunc(Number(value))
  patch({ count: Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), MAX_ITEM_BATCH_SIZE) : 1 })
}

// Planning adds one object per step, so a batch is not offered there (the item stepper says so too).
const count = computed(() => isPlanning.value ? 1 : criteria.value.count)
// An `other` temperature only narrows the list once its degrees are known.
const awaitingCelsius = computed(() => criteria.value.temperatureCategory === 'other' && criteria.value.temperatureCelsius == null)

const { state, asyncStatus } = useQueryColada(() => ({
  ...itemPlacementTargetsQuery({
    category: criteria.value.category ?? 'other',
    count: count.value,
    classification: criteria.value.classification,
    temperatureCategory: awaitingCelsius.value ? undefined : criteria.value.temperatureCategory,
    temperatureCelsius: criteria.value.temperatureCategory === 'other' ? criteria.value.temperatureCelsius : undefined
  }),
  enabled: criteria.value.category != null
}))

const isLoading = computed(() => asyncStatus.value === 'loading' && state.value.status !== 'success')
const errorMessage = computed(() => state.value.status === 'error'
  ? state.value.error?.message ?? 'Something went wrong while looking for locations.'
  : undefined)
const options = computed(() => state.value.status === 'success' ? state.value.data.map(moveTargetOption) : [])

// A criteria change can make the chosen location unsuitable; drop it rather than keep a stale choice.
watch(options, (list) => {
  if (target.value && !list.some(option => option.value === target.value)) target.value = undefined
})
</script>

<template>
  <div class="space-y-4">
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <NFormGroup
        label="Item type"
        :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE }"
      >
        <NSelect
          :model-value="criteria.category ?? undefined"
          :items="ITEM_TYPE_OPTIONS"
          by="value"
          placeholder="Select an item type"
          @update:model-value="onCategoryUpdate"
        />
      </NFormGroup>
      <NFormGroup
        label="Number of items"
        :description="isPlanning ? 'Not available while planning: a step adds one object.' : 'Locations need enough free space for all of them.'"
        :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE, formGroupDescription: 'text-muted' }"
      >
        <NInput
          :model-value="String(count)"
          type="number"
          min="1"
          :max="MAX_ITEM_BATCH_SIZE"
          step="1"
          :disabled="isPlanning"
          @update:model-value="onCountUpdate"
        />
      </NFormGroup>
      <NFormGroup
        label="Classification"
        description="Locations with the same classification are listed first."
        :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE, formGroupDescription: 'text-muted' }"
      >
        <NSelect
          :model-value="criteria.classification"
          :items="classificationOptions"
          by="value"
          placeholder="Any classification"
          @update:model-value="onClassificationUpdate"
        />
      </NFormGroup>
      <NFormGroup
        label="Storage temperature"
        :description="awaitingCelsius ? 'Enter the temperature to narrow the locations.' : 'Only locations at this temperature are offered.'"
        :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE, formGroupDescription: 'text-muted' }"
      >
        <NSelect
          :model-value="criteria.temperatureCategory"
          :items="temperatureOptions"
          by="value"
          placeholder="Any temperature"
          @update:model-value="onTemperatureUpdate"
        />
      </NFormGroup>
      <NFormGroup
        v-if="criteria.temperatureCategory === 'other'"
        label="Custom temperature (°C)"
        :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE }"
      >
        <NInput
          :model-value="criteria.temperatureCelsius == null ? '' : String(criteria.temperatureCelsius)"
          type="number"
          step="0.1"
          placeholder="e.g. -150"
          @update:model-value="onTemperatureCelsiusUpdate"
        />
      </NFormGroup>
    </div>

    <p
      v-if="criteria.category == null"
      class="text-sm text-muted"
    >
      Choose an item type to see where it can be stored.
    </p>
    <NAlert
      v-else-if="isLoading"
      alert="border-gray"
      title="Looking for locations..."
      description="Checking temperature and free capacity."
      icon="i-lucide-loader-2"
    />
    <NAlert
      v-else-if="errorMessage"
      alert="border-error"
      title="Could not look for locations"
      :description="errorMessage"
      icon="i-lucide-alert-circle"
    />
    <NAlert
      v-else-if="options.length === 0"
      alert="border-warning"
      title="No suitable location"
      description="No equipment or container is active at this temperature and accepts this many items of this type. Try fewer items, or choose a location yourself."
      icon="i-lucide-package-x"
    />
    <NFormGroup
      v-else
      :label="`Suitable locations (${options.length})`"
      :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE }"
    >
      <SelectMoveTarget
        v-model="target"
        :options="options"
      />
    </NFormGroup>
  </div>
</template>
