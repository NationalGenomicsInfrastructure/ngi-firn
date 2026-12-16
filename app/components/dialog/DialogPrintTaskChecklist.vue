<script setup lang="ts">
import type { DisplayTask } from '~~/types/productivity'
import { DEFAULT_CHECKLIST_OPTIONS, openSteps } from '~/utils/tasks/checklistSheet'

/* Prints the open steps of a task on A4, to tick off on paper. */

const props = defineProps<{
  task: DisplayTask
}>()

const { state: stepsState } = useTaskSteps(() => props.task.slug)
const { previewChecklist, downloadChecklist } = useTaskChecklist()
const { showError } = useFirnToast()

const isOpen = ref(false)
const isRendering = ref(false)
const initialsAndDate = ref(DEFAULT_CHECKLIST_OPTIONS.initialsAndDate)
const notesLines = ref(DEFAULT_CHECKLIST_OPTIONS.notesLines > 0)

const steps = computed(() => stepsState.value.data ?? [])
const count = computed(() => openSteps(steps.value).length)

async function render(action: 'preview' | 'download') {
  isRendering.value = true
  const options = {
    initialsAndDate: initialsAndDate.value,
    notesLines: notesLines.value ? DEFAULT_CHECKLIST_OPTIONS.notesLines : 0
  }
  try {
    if (action === 'preview') await previewChecklist(props.task, steps.value, options)
    else await downloadChecklist(props.task, steps.value, options)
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
