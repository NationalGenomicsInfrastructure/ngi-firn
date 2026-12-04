<script setup lang="ts" generic="T extends string">
/*
 * A row of buttons of which at most one is chosen, for answers that must be deliberate (done or
 * skipped, who takes over). Choosing the chosen one again takes the answer back.
 */
export interface TaskChoiceOption<V extends string> {
  value: V
  label: string
  icon: string
  /* UnaUI button variant while chosen. */
  btn?: string
  disabled?: boolean
}

defineProps<{
  options: TaskChoiceOption<T>[]
  /* Names the question for screen readers. */
  label: string
}>()

const model = defineModel<T | null>({ default: null })
</script>

<template>
  <div
    role="group"
    :aria-label="label"
    class="flex flex-wrap gap-2"
  >
    <NButton
      v-for="option in options"
      :key="option.value"
      type="button"
      size="sm"
      :btn="model === option.value ? option.btn ?? 'solid-primary' : 'outline-gray'"
      :leading="option.icon"
      :label="option.label"
      :aria-pressed="model === option.value"
      :disabled="option.disabled"
      @click="model = model === option.value ? null : option.value"
    />
  </div>
</template>
