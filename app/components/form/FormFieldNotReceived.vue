<script setup lang="ts">
/*
 * Lets an add stepper register something that is expected (e.g. ordered) but not here yet. It is
 * then stored nowhere and awaits placement.
 */
const notReceived = defineModel<boolean>({ required: true })
</script>

<template>
  <NFormGroup
    label="Not received yet"
    description="Register it as awaiting placement. It takes up no storage until it is placed."
    :una="{ formGroupLabel: UI_LABEL_STYLE, formGroupDescription: 'text-muted' }"
  >
    <NSwitch v-model="notReceived" />
  </NFormGroup>
</template>
