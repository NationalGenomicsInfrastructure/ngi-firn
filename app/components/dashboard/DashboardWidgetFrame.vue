<script setup lang="ts">
/*
 * Framed dashboard widget with a title bar in the look of the table headers. The default slot
 * holds the content; give it its own padding.
 */
withDefaults(defineProps<{
  title: string
  icon: string
  /* Number of entries, shown at the end of the title bar; leave unset while unknown. */
  count?: number
}>(), {
  count: undefined
})
</script>

<template>
  <section
    class="min-w-0 overflow-hidden border"
    :class="UI_TABLE_FRAME"
  >
    <h2
      class="flex items-center gap-2 px-4 py-3"
      :class="UI_TABLE_HEAD"
    >
      <NIcon :name="icon" />
      {{ title }}
      <NBadge
        v-if="count !== undefined"
        badge="soft-gray"
        :label="String(count)"
        class="ml-auto"
      />
    </h2>
    <slot />
  </section>
</template>
