<script setup lang="ts">
/*
 * Title block of a card or surface: icon, title and the description below it. Put it in the
 * `#header` slot of an `NCard`, at the top of a drawer or dialog, or (size `sm`) above a group of
 * fields inside a form. `#aside` sits at the right edge for badges or counts.
 */
withDefaults(defineProps<{
  title: string
  icon?: string
  description?: string
  /* Heading level; pick the one that fits the page outline. */
  as?: 'h2' | 'h3' | 'h4'
  /* `md` titles a card or surface, `sm` a group of fields inside one. */
  size?: 'md' | 'sm'
}>(), {
  icon: undefined,
  description: undefined,
  as: 'h2',
  size: 'md'
})
</script>

<template>
  <div class="flex min-w-0 items-start gap-3">
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2.5">
        <NIcon
          v-if="icon"
          :name="icon"
          class="shrink-0 text-primary-700 dark:text-primary-400"
          :class="size === 'sm' ? 'text-[18px]' : 'text-[22px]'"
        />
        <component
          :is="as"
          class="font-semibold"
          :class="size === 'sm' ? 'text-base' : 'text-xl'"
        >
          {{ title }}
        </component>
      </div>
      <p
        v-if="description"
        class="mt-1 text-muted"
        :class="size === 'sm' ? 'text-sm' : 'text-[15px]'"
      >
        {{ description }}
      </p>
    </div>
    <slot name="aside" />
  </div>
</template>
