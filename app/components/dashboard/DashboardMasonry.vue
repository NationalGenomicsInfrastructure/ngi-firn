<script setup lang="ts">
import { useMounted } from '@vueuse/core'

/*
 * Two-column masonry layout: wrap each entry in <DashboardMasonryItem>. The grid has 1px rows and
 * every item spans as many as it is tall, so dense auto-placement puts the next one into whichever
 * column is shorter. The DOM keeps the given order, unlike CSS `columns`, which fills one column
 * after the other. Native CSS masonry is not yet supported widely enough.
 */
// Until the items are measured (server rendering) this is a plain grid, so that nothing overlaps.
const isMounted = useMounted()
</script>

<template>
  <div
    class="grid grid-cols-1 lg:grid-cols-2 gap-x-8 items-start grid-flow-row-dense"
    :class="isMounted ? 'auto-rows-[1px] -mb-8' : 'gap-y-8'"
  >
    <slot />
  </div>
</template>
