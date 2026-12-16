<script setup lang="ts">
/*
 * One read-only value of a detail page: small icon and caption above, the value at reading size
 * below. For the full listing of a record; where facts only need to be glanced at (expanded table
 * rows, overview panels), use `TableFactGroup`. Put richer content than text in the default slot.
 */
const props = defineProps<{
  label: string
  icon?: string
  value?: string | number | null
  /* Key figure: set in a tinted tile with a larger value. */
  prominent?: boolean
  /* Smaller value (`text-sm`) for fields inside a card that sits in a grid. */
  compact?: boolean
}>()

const text = computed(() => props.value == null || props.value === '' ? '—' : String(props.value))
</script>

<template>
  <div :class="prominent ? 'rounded-[10px] border border-primary-100 bg-primary-50/60 px-4 py-3 dark:border-primary-900 dark:bg-primary-950/60' : ''">
    <div class="flex items-center gap-1.5">
      <NIcon
        v-if="icon"
        :name="icon"
        class="shrink-0 text-sm text-primary-600 dark:text-primary-400"
        aria-hidden="true"
      />
      <span :class="UI_LABEL_STYLE">{{ label }}</span>
    </div>
    <div
      class="mt-1 font-medium"
      :class="[prominent ? 'text-xl font-semibold' : compact ? 'text-sm' : 'text-base', icon ? 'pl-5.5' : '']"
    >
      <slot>{{ text }}</slot>
    </div>
  </div>
</template>
