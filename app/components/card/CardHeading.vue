<script setup lang="ts">
/*
 * Title block of a card or surface: icon, title and the description below it. Put it in the
 * `#header` slot of an `NCard`.
 */
withDefaults(defineProps<{
  title: string
  icon?: string
  description?: string
  /* Heading level; pick the one that fits the page outline. */
  as?: 'h2' | 'h3'
}>(), {
  icon: undefined,
  description: undefined,
  as: 'h2'
})
</script>

<template>
  <div class="min-w-0">
    <div class="flex items-center gap-2.5">
      <NIcon
        v-if="icon"
        :name="icon"
        class="shrink-0 text-[22px] text-primary-700 dark:text-primary-400"
      />
      <component
        :is="as"
        class="text-xl font-semibold"
      >
        {{ title }}
      </component>
    </div>
    <p
      v-if="description"
      class="mt-1 text-[15px] text-muted"
    >
      {{ description }}
    </p>
  </div>
</template>
