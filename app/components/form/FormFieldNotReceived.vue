<script setup lang="ts">
import { useIsPlanning } from '~/composables/usePlanningSession'

/*
 * Lets an add stepper register something that is expected (e.g. ordered) but not here yet. It is
 * then stored nowhere and awaits placement. While planning the choice is off: the step that is
 * added instead needs a destination.
 */
const notReceived = defineModel<boolean>({ required: true })
const isPlanning = useIsPlanning()
</script>

<template>
  <NFormGroup
    label="Not received yet"
    :description="isPlanning
      ? 'Not available while planning: a planned step needs a destination.'
      : 'Register it as awaiting placement. It takes up no storage until it is placed.'"
    :una="{ formGroupLabel: UI_LABEL_STYLE, formGroupDescription: 'text-muted' }"
  >
    <NSwitch
      :model-value="notReceived && !isPlanning"
      :disabled="isPlanning"
      @update:model-value="(value: boolean) => notReceived = value"
    />
  </NFormGroup>
</template>
