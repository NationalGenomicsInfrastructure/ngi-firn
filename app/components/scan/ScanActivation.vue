<script setup lang="ts">
import type { DisplayTaskActivation } from '~~/types/productivity'
import { recordTaskOutcomes } from '~/utils/mutations/tasks/activations'
import { markedOutcomes } from '~/utils/tasks/recording'
import { stepNumbers, stepSummary } from '~/utils/tasks/steps'

/*
 * Carrying out one activation at the bench: tick Done or Skip, check the summary, record. Nothing is
 * sent before that, and unticked steps stay held.
 *
 * Keyboard-wedge safety as in ScanBasket: a scanner's Enter must never tick, record or confirm.
 */

const props = defineProps<{
  activation: DisplayTaskActivation
  /* Keep the Record button in view; only useful while this is the only activation shown. */
  sticky?: boolean
  /* A function, not an event: the component may be gone by the time the answer arrives. */
  onFinished: () => void
}>()

const drafts = useActivationDrafts()

/* Numbered within the activation, so that "#2" in a note is the second step on this screen. */
const numbers = computed(() => stepNumbers(props.activation.steps))
const marks = computed({
  get: () => drafts.draftOf(props.activation).marks,
  set: value => drafts.setMarks(props.activation, value)
})

const outcomes = computed(() => markedOutcomes(props.activation, marks.value))
const named = (result: 'completed' | 'skipped') => outcomes.value
  .filter(outcome => outcome.result === result)
  .flatMap((outcome) => {
    const step = props.activation.steps.find(candidate => candidate.stepId === outcome.stepId)
    return step ? [{ stepId: step.stepId, text: `#${numbers.value.get(step.stepId)} ${stepSummary(step)}` }] : []
  })
const summary = computed(() => [
  { title: 'Done', steps: named('completed') },
  { title: 'Skipped: their inventory is released', steps: named('skipped') }
].filter(group => group.steps.length))

const counts = computed(() => {
  const done = outcomes.value.filter(outcome => outcome.result === 'completed').length
  return `${done} done · ${outcomes.value.length - done} skipped`
})

const isConfirming = ref(false)
const { recordTaskOutcomesAsync, isLoading } = recordTaskOutcomes()

function openSummary(event: MouseEvent) {
  if (event.detail === 0 || !outcomes.value.length) return
  isConfirming.value = true
}

async function record(event: MouseEvent) {
  if (event.detail === 0 || isLoading.value || !outcomes.value.length) return
  const { activation, onFinished } = props
  const sent = outcomes.value
  const { operationId, reportedAt } = drafts.startAttempt(activation)
  // Closed before sending: recording the last steps removes this component, and an open dialog
  // torn down with it could leave the page locked.
  isConfirming.value = false
  try {
    const result = await recordTaskOutcomesAsync({
      taskSlug: activation.taskSlug,
      activationId: activation.activationId,
      source: 'scanner',
      operationId,
      reportedAt,
      outcomes: sent
    })
    drafts.finishAttempt(activation)
    if (result.activation.state === 'finished') onFinished()
  }
  catch {
    // Already reported. The ticks and the attempt stay for another try.
  }
}
</script>

<template>
  <section class="space-y-4">
    <NAlert
      v-if="activation.state === 'needs_reconciliation'"
      alert="border-warning"
      title="This work needs reconciliation"
      description="Some of it is in doubt. Resolve it on the task page before recording more."
      icon="i-lucide-triangle-alert"
    />

    <template v-if="activation.actions.record">
      <p
        v-if="activation.actions.record.blockedReason"
        class="text-sm text-muted"
      >
        {{ activation.actions.record.blockedReason }}
      </p>
      <TaskRecordForm
        v-model="marks"
        :activation="activation"
        :numbers="numbers"
        :disabled="isLoading || !!activation.actions.record.blockedReason"
        large
      />
      <div
        class="bg-background/95 pt-3"
        :class="sticky ? 'sticky bottom-0 z-10 -mx-4 border-t border-muted px-4 backdrop-blur' : undefined"
        :style="sticky ? 'padding-bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px))' : undefined"
      >
        <NButton
          btn="solid-success"
          size="xl"
          leading="i-lucide-clipboard-check"
          :label="outcomes.length ? `Record ${counts}` : 'Record'"
          class="min-h-16 w-full text-lg font-semibold"
          :loading="isLoading"
          :disabled="!outcomes.length || isLoading || !!activation.actions.record.blockedReason"
          @mousedown.prevent
          @click="openSummary"
        />
      </div>
    </template>

    <ul
      v-else
      class="divide-y divide-muted"
    >
      <li
        v-for="step in activation.steps"
        :key="step.stepId"
        class="flex flex-wrap items-start justify-between gap-2 py-3"
      >
        <TaskStepLine
          :step="step"
          :number="numbers.get(step.stepId)"
          large
        />
        <TaskStepProgress :step="step" />
      </li>
    </ul>

    <NButton
      v-if="!activation.actions.record"
      size="lg"
      btn="soft-primary hover:outline-primary"
      leading="i-lucide-external-link"
      label="Open on the task page"
      :to="`/tasks/details/${encodeURIComponent(activation.taskSlug)}/work`"
    />

    <NDialog
      :open="isConfirming"
      title="Record this?"
      :description="`${counts}. This is final.`"
      @update:open="isConfirming = $event"
    >
      <div class="max-h-[50vh] space-y-3 overflow-y-auto p-4">
        <div
          v-for="group in summary"
          :key="group.title"
        >
          <p :class="[UI_LABEL_STYLE, '!text-sm']">
            {{ group.title }}
          </p>
          <ul class="space-y-1 text-lg">
            <li
              v-for="step in group.steps"
              :key="step.stepId"
              class="break-words"
            >
              {{ step.text }}
            </li>
          </ul>
        </div>
      </div>
      <template #footer>
        <div class="flex w-full shrink-0 flex-col-reverse gap-4 sm:flex-row sm:justify-between">
          <NButton
            label="Go back"
            size="lg"
            btn="soft-gray hover:outline-gray"
            leading="i-lucide-arrow-left"
            @click="isConfirming = false"
          />
          <NButton
            label="Record"
            size="lg"
            btn="solid-success"
            leading="i-lucide-check-check"
            @mousedown.prevent
            @click="record"
          />
        </div>
      </template>
    </NDialog>
  </section>
</template>
