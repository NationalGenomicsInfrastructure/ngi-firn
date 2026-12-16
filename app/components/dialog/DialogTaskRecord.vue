<script setup lang="ts">
import type { DisplayTaskActivation } from '~~/types/productivity'
import { recordTaskOutcomes } from '~/utils/mutations/tasks/activations'
import { type StepMarks, markedOutcomes } from '~/utils/tasks/recording'

/*
 * Record held steps from the task page, e.g. after the fact or from a paper list. Nothing is sent
 * until Record, and unticked steps stay held.
 */

const props = defineProps<{
  activation: DisplayTaskActivation
  numbers: Map<string, number>
  blocked: boolean
}>()

const isOpen = ref(false)
const marks = ref<StepMarks>({})
const fromPaper = ref(false)
/* A datetime-local value: local time without offset. */
const doneAt = ref('')

function onOpenChange(open: boolean) {
  isOpen.value = open
  marks.value = {}
  fromPaper.value = false
  doneAt.value = ''
}

const outcomes = computed(() => markedOutcomes(props.activation, marks.value))
const label = computed(() => {
  const done = outcomes.value.filter(outcome => outcome.result === 'completed').length
  const skipped = outcomes.value.length - done
  if (!outcomes.value.length) return 'Record'
  return `Record ${done} done · ${skipped} skipped`
})

const { recordTaskOutcomesAsync, isLoading } = recordTaskOutcomes()
const operationIdFor = useOperationId()

async function record() {
  if (!outcomes.value.length) return
  try {
    const input = {
      taskSlug: props.activation.taskSlug,
      activationId: props.activation.activationId,
      source: fromPaper.value ? 'paper' as const : 'online' as const,
      reportedAt: doneAt.value ? new Date(doneAt.value).toISOString() : null,
      outcomes: outcomes.value
    }
    await recordTaskOutcomesAsync({ ...input, operationId: operationIdFor(input) })
    // Steps that could not be recorded are named in a toast and stay on the card.
    onOpenChange(false)
  }
  catch {
    // Already reported. Keep the ticks for another try.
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
        title="Record work"
        description="Tick what was done and what was skipped. This is final; steps you leave unticked stay held."
        icon="i-lucide-clipboard-check"
      />
    </template>
    <template #trigger>
      <NButton
        label="Record"
        size="sm"
        btn="solid-primary"
        leading="i-lucide-clipboard-check"
        :disabled="blocked"
      />
    </template>

    <div class="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
      <TaskRecordForm
        v-model="marks"
        :activation="activation"
        :numbers="numbers"
      />
      <NSeparator />
      <NFormGroup
        label="Done earlier at"
        description="Leave empty if it was just now."
        :una="{ formGroupLabel: UI_LABEL_STYLE, formGroupDescription: 'text-muted' }"
      >
        <NInput
          v-model="doneAt"
          type="datetime-local"
        />
      </NFormGroup>
      <NCheckbox
        :model-value="fromPaper"
        label="Recorded from a paper list"
        @update:model-value="value => fromPaper = value === true"
      />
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
          :label="label"
          btn="solid-primary"
          leading="i-lucide-save"
          :disabled="!outcomes.length"
          :loading="isLoading"
          @click="record"
        />
      </div>
    </template>
  </NDialog>
</template>
