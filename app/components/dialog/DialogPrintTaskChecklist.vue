<script setup lang="ts">
import type { DisplayTask } from '~~/types/productivity'
import { buildStepCode } from '~~/schemas/tasks/stepCode'
import { DEFAULT_CHECKLIST_OPTIONS, openSteps } from '~/utils/tasks/checklistSheet'

/* Prints the open steps of a task on A4, to tick off on paper. */

const props = defineProps<{
  task: DisplayTask
}>()

const { state: stepsState } = useTaskSteps(() => props.task.slug)
const { state: activationsState } = useMyActivations()
const { previewChecklist, downloadChecklist } = useTaskChecklist()
const { showError } = useFirnToast()

const isOpen = ref(false)
const isRendering = ref(false)
const initialsAndDate = ref(DEFAULT_CHECKLIST_OPTIONS.initialsAndDate)
const notesLines = ref(DEFAULT_CHECKLIST_OPTIONS.notesLines > 0)
const scanCodes = ref(true)

const steps = computed(() => stepsState.value.data ?? [])
const count = computed(() => openSteps(steps.value).length)

/*
 * Only steps held in the user's own activation can be recorded, so only they get a code. Codes of
 * steps that are not open on the sheet are left out.
 */
const codes = computed<Record<string, string>>(() => {
  const open = new Set(openSteps(steps.value).map(step => step.stepId))
  return Object.fromEntries((activationsState.value.data ?? [])
    .filter(activation => activation.taskSlug === props.task.slug && activation.state === 'active')
    .flatMap(activation => activation.steps
      .filter(step => step.state === 'held' && open.has(step.stepId))
      .map(step => [step.stepId, buildStepCode(activation.activationId, step.stepId)])))
})
const printedCodes = computed(() => scanCodes.value ? codes.value : {})
const codeCount = computed(() => Object.keys(codes.value).length)

async function render(action: 'preview' | 'download') {
  isRendering.value = true
  const options = {
    initialsAndDate: initialsAndDate.value,
    notesLines: notesLines.value ? DEFAULT_CHECKLIST_OPTIONS.notesLines : 0
  }
  try {
    if (action === 'preview') await previewChecklist(props.task, steps.value, options, printedCodes.value)
    else await downloadChecklist(props.task, steps.value, options, printedCodes.value)
  }
  catch (error) {
    showError(error instanceof Error ? error.message : String(error), 'Could not create the checklist')
  }
  finally {
    isRendering.value = false
  }
}
</script>

<template>
  <NDialog
    :open="isOpen"
    @update:open="isOpen = $event"
  >
    <template #header>
      <DialogHeading
        title="Print checklist"
        description="An A4 sheet with the open steps, to tick off on paper."
        icon="i-lucide-printer"
      />
    </template>
    <template #trigger>
      <NButton
        label="Print checklist"
        size="sm"
        btn="soft-primary hover:outline-primary"
        leading="i-lucide-printer"
        :disabled="count === 0"
      />
    </template>

    <div class="p-4 space-y-4">
      <p class="text-muted text-sm">
        <span class="font-semibold">{{ count }}</span>
        open step{{ count === 1 ? '' : 's' }} will be printed.
      </p>
      <NCheckbox
        :model-value="initialsAndDate"
        label="Columns for initials and date"
        @update:model-value="value => initialsAndDate = value === true"
      />
      <template v-if="codeCount > 0">
        <NCheckbox
          :model-value="scanCodes"
          :label="`Barcodes to scan finished steps (${codeCount})`"
          @update:model-value="value => scanCodes = value === true"
        />
        <p class="text-muted text-xs">
          Scan them on the Plans tab of the scanner page to tick the steps as done. Only steps you have activated get a code.
        </p>
      </template>
      <NCheckbox
        :model-value="notesLines"
        label="Lines for notes at the end"
        @update:model-value="value => notesLines = value === true"
      />
    </div>

    <template #footer>
      <div class="flex flex-col flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
        <NDialogClose>
          <NButton
            label="Close"
            btn="soft-gray hover:outline-gray"
            leading="i-lucide-x"
          />
        </NDialogClose>
        <div class="flex flex-col gap-4 sm:flex-row">
          <NButton
            label="Preview PDF"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-eye"
            :loading="isRendering"
            :disabled="count === 0"
            @click="render('preview')"
          />
          <NButton
            label="Download PDF"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-download"
            :loading="isRendering"
            :disabled="count === 0"
            @click="render('download')"
          />
        </div>
      </div>
    </template>
  </NDialog>
</template>
