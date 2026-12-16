<script setup lang="ts">
import type { DisplayTaskStep } from '~~/types/productivity'
import type { UpdatePlannedStepSchemaInput } from '~~/schemas/tasks/steps'
import { requiresLogComment } from '~~/schemas/inventory/metadata'
import { addTaskSteps, updateTaskStep } from '~/utils/mutations/tasks/steps'
import { type StepTexts, stepSummary, stepTexts, toStepPayloadInput } from '~/utils/tasks/steps'

/*
 * Add a to-do to a task, or change a planned step. What an inventory step does is planned in the
 * inventory, so here only its note and its prerequisites change. Render it only when the server
 * offers that (task.actions.planSteps, step.actions.edit).
 */
const props = defineProps<{
  taskSlug: string
  /* The whole checklist, to choose prerequisites from. */
  steps: DisplayTaskStep[]
  /* The step to edit; omit to add a to-do. */
  step?: DisplayTaskStep
}>()

interface Draft extends StepTexts {
  dependsOn: string[]
}

const isOpen = ref(false)
/* The step as it was when the dialog opened, and the edited copy of it. */
const original = ref<Draft>({ title: '', note: '', dependsOn: [] })
const draft = ref<Draft>({ title: '', note: '', dependsOn: [] })

const isTodo = computed(() => !props.step || props.step.payload.kind === 'text')
const needsNote = computed(() =>
  props.step?.payload.kind === 'inventory' && requiresLogComment(props.step.payload.action))

function onOpenChange(open: boolean) {
  isOpen.value = open
  if (!open) return
  original.value = props.step
    ? { ...stepTexts(props.step.payload), dependsOn: [...props.step.dependsOn] }
    : { title: '', note: '', dependsOn: [] }
  draft.value = { ...original.value, dependsOn: [...original.value.dependsOn] }
}

const prerequisiteOptions = computed(() => props.steps.flatMap((step, index) =>
  step.stepId === props.step?.stepId
    ? []
    : [{ value: step.stepId, label: `#${index + 1} · ${stepSummary(step)}` }]
))

const textsChanged = computed(() =>
  draft.value.title !== original.value.title || draft.value.note !== original.value.note)
const prerequisitesChanged = computed(() =>
  [...draft.value.dependsOn].sort().join() !== [...original.value.dependsOn].sort().join())

const canSave = computed(() => {
  if (isTodo.value && !draft.value.title.trim()) return false
  if (needsNote.value && !draft.value.note.trim()) return false
  return !props.step || textsChanged.value || prerequisitesChanged.value
})

const { mutateAsync: addAsync, isLoading: isAdding } = addTaskSteps()
const { mutateAsync: updateAsync, isLoading: isUpdating } = updateTaskStep()

async function save() {
  if (!canSave.value) return
  const { title, note, dependsOn } = draft.value
  try {
    if (props.step) {
      const changes: Omit<UpdatePlannedStepSchemaInput, 'stepId'> = {
        ...(textsChanged.value && { payload: toStepPayloadInput(props.step.payload, { title, note }) }),
        ...(prerequisitesChanged.value && { dependsOn })
      }
      await updateAsync({ taskSlug: props.taskSlug, stepId: props.step.stepId, ...changes })
    }
    else {
      await addAsync({
        taskSlug: props.taskSlug,
        steps: [{ payload: { kind: 'text', title: title.trim(), body: note.trim() || null }, dependsOn }]
      })
    }
    isOpen.value = false
  }
  catch {
    // The mutation has already shown the reason. Keep the dialog and the edits for another try.
  }
}
</script>

<template>
  <NDialog
    :open="isOpen"
    @update:open="onOpenChange"
  >
    <template #header>
      <DialogHeading
        :title="step ? 'Edit step' : 'Add free-text step'"
        :description="step ? stepSummary(step) : 'An action in the lab unrelated to the inventory.'"
        icon="i-lucide-list-plus"
      />
    </template>
    <template #trigger>
      <NButton
        v-if="step"
        icon
        size="xs"
        btn="ghost-gray hover:soft-primary"
        label="i-lucide-pencil"
        aria-label="Edit step"
      />
      <NButton
        v-else
        label="Add free-text step"
        size="sm"
        btn="soft-primary hover:outline-primary"
        leading="i-lucide-list-plus"
      />
    </template>

    <div class="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
      <NFormGroup
        v-if="isTodo"
        label="Title"
        :una="{ formGroupLabel: UI_LABEL_STYLE }"
      >
        <NInput
          v-model="draft.title"
          placeholder="e.g. Clean the fridge"
          @keydown.enter.prevent="save"
        />
      </NFormGroup>

      <NFormGroup
        :label="needsNote ? 'Recipient / note (required)' : isTodo ? 'Details' : 'Note'"
        :una="{ formGroupLabel: UI_LABEL_STYLE }"
      >
        <NInput
          v-model="draft.note"
          type="textarea"
          :rows="3"
          placeholder="Optional"
        />
      </NFormGroup>

      <NFormGroup
        v-if="prerequisiteOptions.length"
        label="Prerequisites"
        description="Steps that have to be done before this one."
        :una="{ formGroupLabel: UI_LABEL_STYLE, formGroupDescription: 'text-muted' }"
      >
        <NSelect
          :model-value="draft.dependsOn"
          :items="prerequisiteOptions"
          multiple
          placeholder="None"
          aria-label="Prerequisites"
          @update:model-value="(value: unknown) => draft.dependsOn = (value as string[]) ?? []"
        />
      </NFormGroup>
    </div>

    <template #footer>
      <div class="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
        <NDialogClose>
          <NButton
            label="Cancel"
            btn="soft-gray hover:outline-gray"
            leading="i-lucide-x"
          />
        </NDialogClose>
        <NButton
          :label="step ? 'Save' : 'Add free-text step'"
          btn="solid-primary"
          leading="i-lucide-save"
          :disabled="!canSave"
          :loading="isAdding || isUpdating"
          @click="save"
        />
      </div>
    </template>
  </NDialog>
</template>
