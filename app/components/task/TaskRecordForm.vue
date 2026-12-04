<script setup lang="ts">
import type { DisplayTaskActivation, DisplayTaskStep } from '~~/types/productivity'
import { type StepMarks, groupBySource, markRestDone, markStates } from '~/utils/tasks/recording'

/*
 * Tick what was done and what was skipped among the held steps of an activation, grouped by where
 * the objects are taken from. Presentational: the ticks live with the caller, which sends them (see
 * ~/utils/tasks/recording).
 */

const props = defineProps<{
  activation: DisplayTaskActivation
  numbers: Map<string, number>
  /* For use at the bench: large buttons that a barcode scanner cannot press. */
  large?: boolean
  disabled?: boolean
}>()

const marks = defineModel<StepMarks>({ required: true })

const states = computed(() => markStates(props.activation, marks.value))
const held = computed(() => props.activation.steps.filter(step => step.state === 'held'))
const groups = computed(() => groupBySource(held.value.filter(step => !step.followUpOf)))
const followUps = computed(() => held.value.filter(step => step.followUpOf))

const sections = computed(() => [
  ...groups.value.map(group => ({
    key: group.key,
    title: group.label === null ? 'To do' : `From ${group.label}`,
    grouped: group.label !== null,
    steps: group.steps
  })),
  ...(followUps.value.length
    ? [{ key: 'later', title: 'Later (stays open until ticked)', grouped: false, steps: followUps.value }]
    : [])
])

function options(step: DisplayTaskStep) {
  const state = states.value.get(step.stepId)
  return [
    { value: 'completed' as const, label: 'Done', icon: 'i-lucide-check', btn: 'solid-success', disabled: !!state?.doneBlockedBy },
    { value: 'skipped' as const, label: 'Skip', icon: 'i-lucide-skip-forward', btn: 'solid-yellow', disabled: state?.forced }
  ]
}

function note(step: DisplayTaskStep): string | null {
  const state = states.value.get(step.stepId)
  if (!state?.doneBlockedBy) return null
  const prerequisite = `#${props.numbers.get(state.doneBlockedBy.stepId) ?? '?'}`
  if (state.forced) return `Skipped because ${prerequisite} is skipped.`
  return state.doneBlockedBy.reason === 'skipped'
    ? `Cannot be done: ${prerequisite} was not done.`
    : `Mark ${prerequisite} done first.`
}

function setMark(stepId: string, mark: 'completed' | 'skipped' | null) {
  marks.value = { ...marks.value, [stepId]: mark ?? undefined }
}

function onRestMousedown(event: MouseEvent) {
  if (props.large) event.preventDefault()
}

function onRest(event: MouseEvent) {
  if (props.large && event.detail === 0) return
  marks.value = markRestDone(props.activation, marks.value)
}
</script>

<template>
  <div class="space-y-4">
    <section
      v-for="section in sections"
      :key="section.key"
    >
      <p :class="[UI_LABEL_STYLE, large ? '!text-sm' : undefined]">
        {{ section.title }}
      </p>
      <ul class="divide-y divide-muted">
        <li
          v-for="step in section.steps"
          :key="step.stepId"
          class="space-y-2 py-3"
        >
          <TaskStepLine
            :step="step"
            :number="numbers.get(step.stepId)"
            :grouped="section.grouped"
            :large="large"
          />
          <TaskChoice
            :model-value="states.get(step.stepId)?.mark ?? null"
            :options="options(step)"
            :label="`Outcome of step ${numbers.get(step.stepId)}`"
            :large="large"
            :disabled="disabled"
            @update:model-value="mark => setMark(step.stepId, mark)"
          />
          <p
            v-if="note(step)"
            class="text-muted"
            :class="large ? 'text-base' : 'text-xs'"
          >
            {{ note(step) }}
          </p>
        </li>
      </ul>
    </section>
    <NButton
      v-if="groups.length"
      type="button"
      :size="large ? 'lg' : 'sm'"
      btn="soft-gray hover:outline-gray"
      leading="i-lucide-list-checks"
      label="Mark rest done"
      :class="large ? 'min-h-14 w-full' : undefined"
      :disabled="disabled"
      @mousedown="onRestMousedown"
      @click="onRest"
    />
  </div>
</template>
