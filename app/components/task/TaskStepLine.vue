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
  /* In a list grouped by source, only the slot within it is left to say. */
  grouped?: boolean
  /* Larger type for reading at arm's length at the bench. */
  large?: boolean
}>()

const payload = computed(() => props.step.payload)

/* The current place of an open step's target, else the one recorded when it was planned. */
const origin = computed(() => {
  if (payload.value.kind !== 'inventory') return null
  const location = payload.value.targetLocation
  if (props.grouped) return location?.slot ? `slot ${location.slot}` : null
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
  <div
    class="min-w-0"
    :class="large ? 'space-y-1.5 text-lg' : 'space-y-0.5 text-sm'"
  >
    <p class="flex flex-wrap items-center gap-1.5">
      <span
        v-if="number"
        class="font-semibold text-muted"
      >#{{ number }}</span>
      <BadgesInventoryAction
        v-if="payload.kind === 'inventory'"
        :action-type="payload.action"
        :tense="step.state === 'completed' ? 'past' : 'imperative'"
        :class="large ? '!text-sm' : undefined"
      />
      <span
        class="font-semibold break-words"
        :class="large ? 'text-xl' : undefined"
      >
        {{ payload.kind === 'text' ? payload.title : payload.target.entity.name }}
      </span>
    </p>
    <p
      v-if="origin"
      class="text-muted break-words"
      :class="large ? 'text-base' : 'text-xs'"
    >
      {{ grouped ? origin : `From ${origin}` }}
    </p>
    <p
      v-if="goal"
      class="break-words"
      :class="large ? 'text-base font-medium' : 'text-xs'"
    >
      To {{ goal }}
    </p>
  </div>
</template>
