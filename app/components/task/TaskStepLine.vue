<script setup lang="ts">
import type { DisplayTaskInventoryDestination, DisplayTaskStep } from '~~/types/productivity'
import { slotLabel } from '~/utils/tasks/steps'

/*
 * One step in a list of work: its checklist number, what to do, and where to take the object from
 * and to. Compact counterpart of TaskStepDefinition and TaskStepLocation.
 */

const props = defineProps<{
  step: DisplayTaskStep
  number?: number
  /* Where the object would go instead of what the step says (activation preview). */
  destination?: DisplayTaskInventoryDestination | null
}>()

const payload = computed(() => props.step.payload)

/* The current place of an open step's target, else the one recorded when it was planned. */
const origin = computed(() => {
  if (payload.value.kind !== 'inventory') return null
  const location = payload.value.targetLocation
  if (!location?.parent) return payload.value.target.pathLabel || null
  return location.slot ? `${location.parent.name} · slot ${location.slot}` : location.parent.name
})

const goal = computed(() => {
  if (payload.value.kind !== 'inventory') return null
  const destination = props.destination ?? payload.value.destination
  if (!destination) return null
  const name = destination.parent.pathLabel || destination.parent.entity.name
  return destination.position ? `${name} · slot ${slotLabel(destination.position)}` : name
})
</script>

<template>
  <div class="min-w-0 space-y-0.5 text-sm">
    <p class="flex flex-wrap items-center gap-1.5">
      <span
        v-if="number"
        class="font-semibold text-muted"
      >#{{ number }}</span>
      <BadgesInventoryAction
        v-if="payload.kind === 'inventory'"
        :action-type="payload.action"
        :tense="step.state === 'completed' ? 'past' : 'imperative'"
      />
      <span class="font-semibold break-words">
        {{ payload.kind === 'text' ? payload.title : payload.target.entity.name }}
      </span>
    </p>
    <p
      v-if="origin"
      class="text-xs text-muted break-words"
    >
      From {{ origin }}
    </p>
    <p
      v-if="goal"
      class="text-xs break-words"
    >
      To {{ goal }}
    </p>
  </div>
</template>
