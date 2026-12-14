<script setup lang="ts">
import { CONTAINER_CLASSIFICATION_OPTIONS, resolveClassificationFromSelect } from '~/utils/inventory/container'
import type { ContainerClassification } from '~~/schemas/inventory/container'
import { EQUIPMENT_FORM_LABEL_STYLE } from '~/utils/inventory/equipment'

/*
 * Classification picker with a clear button, bound to the surrounding vee-validate form's
 * `classification` field. Containers and items share one vocabulary.
 *
 * Clearing stores `null`, not `undefined`: on update the server reads `undefined` as "leave
 * untouched" and `null` as "unset", and `undefined` would not survive JSON anyway.
 */
const { value: classificationValue, setValue: setClassificationValue } = useField<ContainerClassification | null | undefined>('classification')

function onUpdate(value: unknown) {
  setClassificationValue(resolveClassificationFromSelect(value))
}
</script>

<template>
  <NFormField
    name="classification"
    label="Classification"
    :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
  >
    <div class="flex flex-row gap-2">
      <NSelect
        :model-value="classificationValue ?? undefined"
        :items="CONTAINER_CLASSIFICATION_OPTIONS"
        by="value"
        placeholder="Optional"
        @update:model-value="onUpdate"
      />
      <NButton
        v-if="classificationValue"
        type="button"
        btn="soft-error hover:outline-error"
        label="i-lucide-x-circle"
        icon
        aria-label="Clear classification"
        @click="onUpdate(null)"
      />
    </div>
  </NFormField>
</template>
