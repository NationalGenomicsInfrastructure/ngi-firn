<script setup lang="ts" generic="T extends string">
/*
 * A small group of mutually exclusive choices that share one track, for switching how something is
 * done (a mode), as opposed to FormFieldOptionCards, which explains each choice. `pill` is the rounded
 * variant used inside a sentence.
 */
export interface SegmentedOption<V extends string> {
  value: V
  label: string
  icon?: string
}

const props = defineProps<{
  modelValue: T | undefined
  options: SegmentedOption<T>[]
  /* Names the group for assistive technology. */
  label: string
  pill?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()

function select(value: T) {
  if (value !== props.modelValue) emit('update:modelValue', value)
}
</script>

<template>
  <div
    role="radiogroup"
    :aria-label="label"
    class="inline-flex gap-0.5 p-0.75 border"
    :class="pill ? 'rounded-full border-primary-200 bg-primary-50 dark:border-primary-800 dark:bg-primary-950/40' : 'rounded-lg border-transparent bg-muted'"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      role="radio"
      :aria-checked="option.value === modelValue"
      class="inline-flex items-center gap-1.5 h-8 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      :class="[
        pill ? 'rounded-full' : 'rounded-md',
        option.value === modelValue
          ? (pill ? 'bg-primary-700 text-white dark:bg-primary-500' : 'bg-background text-primary-700 dark:text-primary-300 shadow-sm')
          : (pill ? 'text-primary-700 dark:text-primary-300' : 'text-muted hover:text-foreground')
      ]"
      @click="select(option.value)"
    >
      <NIcon
        v-if="option.icon"
        :name="option.icon"
        class="h-4 w-4 shrink-0"
      />
      {{ option.label }}
    </button>
  </div>
</template>
