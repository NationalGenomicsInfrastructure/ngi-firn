<script setup lang="ts">
import type { DisplayTaskStep } from '~~/types/productivity'
import { removeTaskStep, reorderTaskSteps } from '~/utils/mutations/tasks/steps'
import { stepSummary } from '~/utils/tasks/steps'

/*
 * The planning controls of one checklist row: move it up or down, edit it, remove it. Moving is
 * part of planning the checklist as a whole; editing and removing are offered per step by the
 * server (step.actions).
 */
const props = defineProps<{
  taskSlug: string
  steps: DisplayTaskStep[]
  step: DisplayTaskStep
}>()

const index = computed(() => props.steps.findIndex(entry => entry.stepId === props.step.stepId))

const { reorderTaskSteps: reorder, isLoading: isReordering } = reorderTaskSteps()
const { mutateAsync: removeAsync, isLoading: isRemoving } = removeTaskStep()

/* Swap the step with its neighbour; the server wants the complete new order. */
function move(offset: -1 | 1) {
  const order = props.steps.map(entry => entry.stepId)
  const from = index.value
  const to = from + offset
  if (from < 0 || to < 0 || to >= order.length) return
  ;[order[from], order[to]] = [order[to]!, order[from]!]
  reorder({ taskSlug: props.taskSlug, orderedStepIds: order })
}
</script>

<template>
  <div class="flex items-center justify-end gap-0.5">
    <NButton
      icon
      size="xs"
      btn="ghost-gray"
      label="i-lucide-arrow-up"
      aria-label="Move step up"
      :disabled="index <= 0 || isReordering"
      @click="move(-1)"
    />
    <NButton
      icon
      size="xs"
      btn="ghost-gray"
      label="i-lucide-arrow-down"
      aria-label="Move step down"
      :disabled="index >= steps.length - 1 || isReordering"
      @click="move(1)"
    />
    <!-- Fixed-width slots keep the arrows of all rows aligned. -->
    <span class="inline-flex w-8 justify-center">
      <DialogTaskStep
        v-if="step.actions?.edit"
        :task-slug="taskSlug"
        :steps="steps"
        :step="step"
      />
    </span>
    <span
      class="inline-flex w-8 justify-center"
      :title="step.actions?.remove?.blockedReason ?? undefined"
    >
      <DialogConfirmAction
        v-if="step.actions?.remove"
        icon-only
        title="Remove step"
        :description="`Remove “${stepSummary(step)}” from this task?`"
        trigger-label="Remove step"
        confirm-label="Remove"
        icon="i-lucide-trash-2"
        trigger-btn="ghost-gray hover:soft-error"
        confirm-btn="soft-error hover:outline-error"
        :loading="isRemoving"
        :disabled="!!step.actions.remove.blockedReason"
        :action="() => removeAsync({ taskSlug, stepId: step.stepId })"
      />
    </span>
  </div>
</template>
