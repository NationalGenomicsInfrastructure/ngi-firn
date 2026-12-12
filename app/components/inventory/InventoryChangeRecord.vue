<script setup lang="ts">
import type { InventoryActionChangeRecord } from '~~/types/inventory'
import { formatChangeValue, prettifyFieldName } from '~/utils/inventory/actionLog'

const props = defineProps<{
  change: InventoryActionChangeRecord
}>()

const before = computed(() => formatChangeValue(props.change.before, props.change.field))
const after = computed(() => formatChangeValue(props.change.after, props.change.field))
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
    <span
      class="w-32 shrink-0"
      :class="UI_LABEL_STYLE"
    >{{ prettifyFieldName(change.field) }}</span>
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      <NBadge
        badge="soft-info"
        :label="before"
      />
      <NIcon
        name="i-lucide-arrow-right"
        class="text-muted text-xs shrink-0"
        aria-label="changed to"
      />
      <NBadge
        badge="soft-success"
        :label="after"
      />
    </div>
  </div>
</template>
