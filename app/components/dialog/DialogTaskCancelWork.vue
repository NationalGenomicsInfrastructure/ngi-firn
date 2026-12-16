<script setup lang="ts">
import type { DisplayTaskActivation } from '~~/types/productivity'
import { isLiveStepState } from '~~/schemas/tasks/enums'
import { cancelActivation } from '~/utils/mutations/tasks/activations'

/*
 * Abandon an activation. For every step it still holds, say whether the work was physically done:
 * if not, the step returns to the checklist; if so, it awaits reconciliation.
 */

const props = defineProps<{
  activation: DisplayTaskActivation
  numbers: Map<string, number>
  blocked: boolean
}>()

type Answer = 'done' | 'notDone'

const isOpen = ref(false)
const reason = ref('')
const answers = ref<Partial<Record<string, Answer | null>>>({})

const live = computed(() => props.activation.steps.filter(step => isLiveStepState(step.state)))

/* Held steps count as not done unless said otherwise; a step in doubt needs an explicit answer. */
const answerOf = (stepId: string, state: string): Answer | null =>
  answers.value[stepId] ?? (state === 'needs_reconciliation' ? null : 'notDone')

function onOpenChange(open: boolean) {
  isOpen.value = open
  reason.value = ''
  answers.value = {}
}

const canCancel = computed(() =>
  !!reason.value.trim() && live.value.every(step => answerOf(step.stepId, step.state))
)

const OPTIONS = [
  { value: 'notDone' as const, label: 'Not done', icon: 'i-lucide-undo-2' },
  { value: 'done' as const, label: 'Was done', icon: 'i-lucide-check', btn: 'solid-success' }
]

const { cancelActivationAsync, isLoading } = cancelActivation()
const operationIdFor = useOperationId()

async function cancel() {
  if (!canCancel.value) return
  try {
    const input = {
      taskSlug: props.activation.taskSlug,
      activationId: props.activation.activationId,
      reason: reason.value.trim(),
      declarations: live.value.map(step => ({
        stepId: step.stepId,
        physicallyPerformed: answerOf(step.stepId, step.state) === 'done'
      }))
    }
    await cancelActivationAsync({ ...input, operationId: operationIdFor(input) })
    onOpenChange(false)
  }
  catch {
    // Already reported. Keep the answers for another try.
  }
}
</script>

<template>
  <NDialog
    :open="isOpen"
    :una="{ dialogContent: '!w-[92vw] !max-w-[36rem]' }"
    @update:open="onOpenChange"
  >
    <template #header>
      <DialogHeading
        title="Cancel activated work"
        description="Steps that were not done return to the checklist and their inventory is freed. Steps that were done must then be reconciled."
        icon="i-lucide-undo-2"
      />
    </template>
    <template #trigger>
      <NButton
        label="Cancel work"
        size="sm"
        btn="soft-error hover:outline-error"
        leading="i-lucide-ban"
        :disabled="blocked"
      />
    </template>

    <div class="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
      <ul
        v-if="live.length"
        class="divide-y divide-muted"
      >
        <li
          v-for="step in live"
          :key="step.stepId"
          class="space-y-2 py-3"
        >
          <TaskStepLine
            :step="step"
            :number="numbers.get(step.stepId)"
          />
          <TaskChoice
            :model-value="answerOf(step.stepId, step.state)"
            :options="OPTIONS"
            :label="`Was step ${numbers.get(step.stepId)} done?`"
            @update:model-value="answer => answers[step.stepId] = answer"
          />
          <p
            v-if="step.state === 'needs_reconciliation'"
            class="text-xs text-muted"
          >
            This step awaits reconciliation: answer explicitly.
          </p>
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-muted"
      >
        An earlier cancellation was interrupted. Cancel again to free what it left held.
      </p>
      <NFormGroup
        label="Reason"
        :una="{ formGroupLabel: UI_LABEL_STYLE }"
      >
        <NInput
          v-model="reason"
          placeholder="e.g. Postponed to next week"
        />
      </NFormGroup>
    </div>

    <template #footer>
      <div class="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
        <NDialogClose>
          <NButton
            label="Go back"
            btn="soft-gray hover:outline-gray"
            leading="i-lucide-arrow-left"
          />
        </NDialogClose>
        <NButton
          label="Cancel work"
          btn="soft-error hover:outline-error"
          leading="i-lucide-ban"
          :disabled="!canCancel"
          :loading="isLoading"
          @click="cancel"
        />
      </div>
    </template>
  </NDialog>
</template>
