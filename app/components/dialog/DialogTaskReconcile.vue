<script setup lang="ts">
import type { TaskReconcileResult } from '~~/schemas/tasks/enums'
import type { DisplayTaskActivation } from '~~/types/productivity'
import { reconcileActivation } from '~/utils/mutations/tasks/activations'

/* Say what really happened to the steps an activation is in doubt about. */

const props = defineProps<{
  activation: DisplayTaskActivation
  numbers: Map<string, number>
  blocked: boolean
}>()

const isOpen = ref(false)
const answers = ref<Partial<Record<string, TaskReconcileResult | null>>>({})

const doubtful = computed(() => props.activation.steps.filter(step => step.state === 'needs_reconciliation'))
const resolutions = computed(() => doubtful.value.flatMap((step) => {
  const result = answers.value[step.stepId]
  return result ? [{ stepId: step.stepId, result }] : []
}))

function onOpenChange(open: boolean) {
  isOpen.value = open
  answers.value = {}
}

const OPTIONS = [
  { value: 'completed' as const, label: 'Done', icon: 'i-lucide-check', btn: 'solid-success' },
  { value: 'skipped' as const, label: 'Not done', icon: 'i-lucide-skip-forward', btn: 'solid-yellow' }
]

const { reconcileActivationAsync, isLoading } = reconcileActivation()
const operationIdFor = useOperationId()

async function reconcile() {
  if (!resolutions.value.length) return
  try {
    const input = {
      taskSlug: props.activation.taskSlug,
      activationId: props.activation.activationId,
      resolutions: resolutions.value
    }
    await reconcileActivationAsync({ ...input, operationId: operationIdFor(input) })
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
        title="Reconcile"
        description="“Done” applies the step to the inventory. “Not done” leaves the inventory as it is and marks the step skipped. This is final."
        icon="i-lucide-scale"
      />
    </template>
    <template #trigger>
      <NButton
        label="Reconcile"
        size="sm"
        btn="solid-primary"
        leading="i-lucide-scale"
        :disabled="blocked"
      />
    </template>

    <ul class="p-4 divide-y divide-muted max-h-[60vh] overflow-y-auto">
      <li
        v-for="step in doubtful"
        :key="step.stepId"
        class="space-y-2 py-3"
      >
        <TaskStepLine
          :step="step"
          :number="numbers.get(step.stepId)"
        />
        <p
          v-if="step.outcome?.failureReason"
          class="text-xs text-error-700 dark:text-error-300 break-words"
        >
          {{ step.outcome.failureReason }}
        </p>
        <TaskChoice
          :model-value="answers[step.stepId] ?? null"
          :options="OPTIONS"
          :label="`Outcome of step ${numbers.get(step.stepId)}`"
          @update:model-value="answer => answers[step.stepId] = answer"
        />
      </li>
    </ul>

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
          :label="`Reconcile ${resolutions.length || ''}`"
          btn="solid-primary"
          leading="i-lucide-scale"
          :disabled="!resolutions.length"
          :loading="isLoading"
          @click="reconcile"
        />
      </div>
    </template>
  </NDialog>
</template>
