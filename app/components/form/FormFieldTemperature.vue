<script setup lang="ts">
import { TEMPERATURE_CATEGORY_OPTIONS, resolveTemperatureCategoryFromSelect } from '~/utils/inventory/temperature'
import type { TemperatureCategory } from '~/utils/inventory/temperature'
import { EQUIPMENT_FORM_LABEL_STYLE } from '~/utils/inventory/equipment'

/*
 * Temperature category picker plus the custom °C input for `other`, bound to the surrounding
 * vee-validate form's `temperatureCategory` / `temperatureCelsius` fields. Renders two form
 * fields (a fragment) so it fits both stacked and grid layouts.
 *
 * The clear button stores `null`, not `undefined`: on update the server reads `undefined` as
 * "leave untouched" and `null` as "unset", and `undefined` would not survive JSON anyway.
 */
const { value: categoryValue, setValue: setCategoryValue } = useField<TemperatureCategory | null | undefined>('temperatureCategory')
const { value: celsiusValue, setValue: setCelsiusValue } = useField<number | null | undefined>('temperatureCelsius')

const showCustomTemperature = computed(() => categoryValue.value === 'other')

function onCategoryUpdate(value: unknown) {
  const resolved = resolveTemperatureCategoryFromSelect(value)
  setCategoryValue(resolved)
  if (resolved !== 'other') setCelsiusValue(null)
}

function onCelsiusUpdate(value: unknown) {
  const parsed = value === '' || value == null ? null : Number(value)
  setCelsiusValue(Number.isFinite(parsed) ? parsed : null)
}
</script>

<template>
  <NFormField
    name="temperatureCategory"
    label="Temperature"
    :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
  >
    <div class="flex flex-row gap-2">
      <NSelect
        :model-value="categoryValue ?? undefined"
        :items="TEMPERATURE_CATEGORY_OPTIONS"
        by="value"
        placeholder="Optional"
        @update:model-value="onCategoryUpdate"
      />
      <NButton
        v-if="categoryValue"
        type="button"
        btn="soft-error hover:outline-error"
        label="i-lucide-x-circle"
        icon
        aria-label="Clear temperature"
        @click="onCategoryUpdate(null)"
      />
    </div>
  </NFormField>
  <NFormField
    v-if="showCustomTemperature"
    name="temperatureCelsius"
    label="Custom temperature (°C)"
    :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
  >
    <NInput
      :model-value="celsiusValue ?? ''"
      type="number"
      step="0.1"
      placeholder="e.g. -150"
      @update:model-value="onCelsiusUpdate"
    />
  </NFormField>
</template>
