<script setup lang="ts">
import { useElementSize } from '@vueuse/core'

// Space below each item, in the 1px rows of <DashboardMasonry>; matches its `gap-x-8` and `-mb-8`.
const GAP = 32

const content = useTemplateRef<HTMLElement>('content')
const { height } = useElementSize(content, undefined, { box: 'border-box' })

const style = computed(() => height.value ? { gridRowEnd: `span ${Math.ceil(height.value) + GAP}` } : undefined)
</script>

<template>
  <div
    class="min-w-0"
    :style="style"
  >
    <!-- flow-root keeps the margins of the content inside the measured height -->
    <div
      ref="content"
      class="flow-root"
    >
      <slot />
    </div>
  </div>
</template>
