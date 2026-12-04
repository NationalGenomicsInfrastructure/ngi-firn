<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { TaskDestinationInput, TaskTargetKind } from '~~/schemas/tasks/common'
import type { ContainerMoveTarget, GridPosition, ItemMoveTarget, SerializedEntityRef } from '~~/types/inventory'
import { liveMoveTargetsQuery } from '~/composables/useMoveTargets'
import { moveTargetOption } from '~/utils/inventory/moveTarget'

/*
 * Choose where a step's object goes instead: a free cell of the planned destination (`cell`), or
 * another destination (`destination`). Offers stored destinations only, as an override may not name
 * one the task has yet to store; planningMoveTargets would, and is owner-only.
 */

const props = defineProps<{
  mode: 'cell' | 'destination'
  targetKind: TaskTargetKind
  targetSlug: string
  /* The destination the step has now. */
  parent: SerializedEntityRef
}>()

const emit = defineEmits<{ choose: [destination: TaskDestinationInput] }>()

const { state: targetsState } = useQuery(() => {
  const options = liveMoveTargetsQuery(props.targetKind, [props.targetSlug])
  return {
    key: options.key,
    query: options.query as () => Promise<(ItemMoveTarget | ContainerMoveTarget)[]>,
    enabled: props.mode === 'destination'
  }
})

const options = computed(() => targetsState.value.data?.map(moveTargetOption) ?? [])
const selected = ref<string | undefined>()
const position = ref<GridPosition | null>(null)

const chosen = computed(() => {
  if (props.mode === 'cell') {
    return props.parent.kind === 'container' ? { kind: 'container' as const, slug: props.parent.slug } : null
  }
  const target = targetsState.value.data?.find(entry => `${entry.kind}:${entry.slug}` === selected.value)
  return target ? { kind: target.kind, slug: target.slug } : null
})

watch(() => chosen.value?.slug, () => {
  position.value = null
})

const canUse = computed(() => !!chosen.value && (props.mode === 'destination' || !!position.value))

function use() {
  if (!chosen.value) return
  emit('choose', { ...chosen.value, position: position.value })
}
</script>

<template>
  <div class="space-y-3 rounded-md border border-muted p-3">
    <template v-if="mode === 'destination'">
      <NAlert
        v-if="targetsState.status === 'error'"
        alert="border-error"
        title="Could not load the destinations"
        :description="targetsState.error.message"
        icon="i-lucide-alert-circle"
      />
      <p
        v-else-if="!targetsState.data"
        class="text-sm text-muted"
      >
        Loading destinations...
      </p>
      <p
        v-else-if="!options.length"
        class="text-sm text-muted"
      >
        No other stored destination can take this object.
      </p>
      <SelectMoveTarget
        v-else
        v-model="selected"
        :options="options"
      />
    </template>

    <InventoryGridSlotPicker
      v-if="chosen?.kind === 'container'"
      :key="chosen.slug"
      v-model="position"
      :parent-slug="chosen.slug"
      parent-kind="container"
      :child-kind="targetKind"
    />

    <NButton
      type="button"
      size="sm"
      btn="solid-primary"
      leading="i-lucide-check"
      :label="mode === 'cell' ? 'Use this cell' : 'Use this destination'"
      :disabled="!canUse"
      @click="use"
    />
  </div>
</template>
