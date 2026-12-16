<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod'
import { updateTaskMetadataSchema } from '~~/schemas/tasks/tasks'
import type { UpdateTaskMetadataSchemaInput } from '~~/schemas/tasks/tasks'
import type { TaskImportance } from '~~/schemas/tasks/enums'
import type { DisplayTask } from '~~/types/productivity'
import { updateTaskMetadata } from '~/utils/mutations/tasks/tasks'
import { isConflictError } from '~/utils/mutations/tasks/cache'
import { focusFirstFormFieldError } from '~/utils/inventory/room'

/*
 * Edit a task's title, description, importance and due date. Render it only when the server offers
 * the user that (task.actions.edit).
 *
 * Only changed fields are sent, together with the editVersion seen when the dialog was opened: a
 * colleague's edit in the meantime is reported as a conflict instead of being overwritten. Sending
 * nothing unchanged also means an overdue due date is never re-submitted by a title fix.
 */
const props = defineProps<{
  task: DisplayTask
}>()

interface Basics {
  title: string
  description: string
  importance: TaskImportance
  dueDate: string | null
}

const isOpen = ref(false)
/* The task's details and edit version at the moment the dialog was opened. */
const snapshot = ref<{ values: Basics, editVersion: number }>()

const { handleSubmit, resetForm } = useForm({
  validationSchema: toTypedSchema(
    updateTaskMetadataSchema.pick({ title: true, description: true, importance: true, dueDate: true })
  ),
  keepValuesOnUnmount: true
})

function onOpenChange(open: boolean) {
  isOpen.value = open
  if (!open) {
    snapshot.value = undefined
    return
  }
  const values: Basics = {
    title: props.task.title,
    description: props.task.description ?? '',
    importance: props.task.importance,
    dueDate: props.task.dueDate
  }
  snapshot.value = { values, editVersion: props.task.editVersion }
  resetForm({ values })
}

const { mutateAsync: updateAsync, isLoading: isSaving } = updateTaskMetadata()

const save = handleSubmit(async (formValues) => {
  const before = snapshot.value
  if (!before) return
  const title = formValues.title?.trim() ?? before.values.title
  const description = formValues.description?.trim() || null
  const dueDate = formValues.dueDate || null

  const patch: UpdateTaskMetadataSchemaInput = {}
  if (title !== before.values.title) patch.title = title
  if (description !== (before.values.description || null)) patch.description = description
  if (formValues.importance && formValues.importance !== before.values.importance) patch.importance = formValues.importance
  if (dueDate !== before.values.dueDate) patch.dueDate = dueDate

  if (Object.keys(patch).length === 0) {
    onOpenChange(false)
    return
  }
  try {
    await updateAsync({ taskSlug: props.task.slug, ...patch, expectedEditVersion: before.editVersion })
    onOpenChange(false)
  }
  catch (error) {
    // The mutation has already shown the reason. A conflict reloads the task, so the snapshot is
    // outdated: close and let the user reopen on the fresh values. Otherwise keep the edits.
    if (isConflictError(error)) onOpenChange(false)
  }
}, ({ errors }) => focusFirstFormFieldError(errors))
</script>

<template>
  <NDialog
    :open="isOpen"
    :_dialog-content="{ class: 'max-h-[90vh] overflow-y-auto' }"
    @update:open="onOpenChange"
  >
    <template #header>
      <DialogHeading
        title="Edit details"
        description="Change the title, description, importance or due date of this task."
        icon="i-lucide-pencil"
      />
    </template>
    <template #trigger>
      <NButton
        label="Edit details"
        size="sm"
        btn="soft-primary hover:outline-primary"
        leading="i-lucide-pencil"
      />
    </template>

    <form
      class="p-4 space-y-4"
      @submit.prevent="save"
    >
      <FormFieldsTaskBasics />
    </form>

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
          label="Save"
          btn="solid-primary"
          leading="i-lucide-save"
          :loading="isSaving"
          @click="save"
        />
      </div>
    </template>
  </NDialog>
</template>
