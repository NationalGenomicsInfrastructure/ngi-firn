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

const props = defineProps<{
  options: TaskChoiceOption<T>[]
  /* Names the question for screen readers. */
  label: string
  /*
   * Full-width buttons for gloved fingers, which a keyboard-wedge scanner cannot press: they take
   * no focus on tap and ignore keyboard-originated clicks.
   */
  large?: boolean
  disabled?: boolean
}>()

const model = defineModel<T | null>({ default: null })

function onMousedown(event: MouseEvent) {
  if (props.large) event.preventDefault()
}

function choose(value: T, event: MouseEvent) {
  // A click with detail 0 came from the keyboard, which at the bench means the scanner's Enter.
  if (props.large && event.detail === 0) return
  model.value = model.value === value ? null : value
}
</script>

<template>
  <div
    role="group"
    :aria-label="label"
    :class="large ? 'grid grid-cols-2 gap-3' : 'flex flex-wrap gap-2'"
  >
    <NButton
      v-for="option in options"
      :key="option.value"
      type="button"
      :size="large ? 'xl' : 'sm'"
      :class="large ? 'min-h-16 text-lg font-semibold' : undefined"
      :btn="model === option.value ? option.btn ?? 'solid-primary' : 'outline-gray'"
      :leading="option.icon"
      :label="option.label"
      :aria-pressed="model === option.value"
      :disabled="disabled || option.disabled"
      @mousedown="onMousedown"
      @click="choose(option.value, $event)"
    />
  </div>
</template>
