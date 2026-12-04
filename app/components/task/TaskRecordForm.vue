<script setup lang="ts">
import type { DisplayTaskActivation, DisplayTaskStep } from '~~/types/productivity'
import { type StepMarks, markRestDone, markStates } from '~/utils/tasks/recording'

/*
 * Tick what was done and what was skipped among the held steps of an activation. Presentational:
 * the ticks live with the caller, which sends them (see ~/utils/tasks/recording).
 */

const props = defineProps<{
  activation: DisplayTaskActivation
  numbers: Map<string, number>
}>()

const marks = defineModel<StepMarks>({ required: true })

const states = computed(() => markStates(props.activation, marks.value))
const held = computed(() => props.activation.steps.filter(step => step.state === 'held'))
const groups = computed(() => [
  { title: null, steps: held.value.filter(step => !step.followUpOf) },
  { title: 'Later (stays open until ticked)', steps: held.value.filter(step => step.followUpOf) }
].filter(group => group.steps.length))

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
  const prerequisite = `#${props.numbers.get(state.doneBlockedBy.stepId)}`
  if (state.forced) return `Skipped because ${prerequisite} is skipped.`
  return state.doneBlockedBy.reason === 'skipped'
    ? `Cannot be done: ${prerequisite} was not done.`
    : `Mark ${prerequisite} done first.`
}

function setMark(stepId: string, mark: 'completed' | 'skipped' | null) {
  marks.value = { ...marks.value, [stepId]: mark ?? undefined }
}
</script>

<template>
  <div class="space-y-3">
    <template
      v-for="group in groups"
      :key="group.title ?? 'now'"
    >
      <p
        v-if="group.title"
        :class="UI_LABEL_STYLE"
      >
        {{ group.title }}
      </p>
      <ul class="divide-y divide-muted">
        <li
          v-for="step in group.steps"
          :key="step.stepId"
          class="space-y-2 py-3"
        >
          <TaskStepLine
            :step="step"
            :number="numbers.get(step.stepId)"
          />
          <TaskChoice
            :model-value="states.get(step.stepId)?.mark ?? null"
            :options="options(step)"
            :label="`Outcome of step ${numbers.get(step.stepId)}`"
            @update:model-value="mark => setMark(step.stepId, mark)"
          />
          <p
            v-if="note(step)"
            class="text-xs text-muted"
          >
            {{ note(step) }}
          </p>
        </li>
      </ul>
    </template>
    <NButton
      type="button"
      size="sm"
      btn="soft-gray hover:outline-gray"
      leading="i-lucide-list-checks"
      label="Mark rest done"
      @click="marks = markRestDone(activation, marks)"
    />
  </div>
</template>
