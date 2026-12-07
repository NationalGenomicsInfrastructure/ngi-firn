<script setup lang="ts">
import type { TaskImportance } from '~~/schemas/tasks/enums'

/*
 * Title, description, importance and due date of a task. Bound to the surrounding vee-validate
 * form by field name, so it is used inside a component that calls useForm (the creation stepper
 * and the edit dialog).
 */
const { value: importanceValue, setValue: setImportanceValue } = useField<TaskImportance>('importance')
const { value: dueDateValue, setValue: setDueDateValue } = useField<string | null | undefined>('dueDate')
</script>

<template>
  <NFormField
    name="title"
    label="Title"
    :una="{ formLabel: UI_LABEL_STYLE }"
  >
    <NInput placeholder="e.g. Aliquot the new antibody batch" />
  </NFormField>

  <NFormField
    name="description"
    label="Description"
    :una="{ formLabel: UI_LABEL_STYLE }"
  >
    <NInput
      type="textarea"
      :rows="3"
      placeholder="Optional notes"
    />
  </NFormField>

  <NFormField
    name="importance"
    label="Importance"
    :una="{ formLabel: UI_LABEL_STYLE }"
  >
    <FormFieldTaskImportance
      :model-value="importanceValue"
      @update:model-value="setImportanceValue"
    />
  </NFormField>

  <NFormField
    name="dueDate"
    label="Due date"
    :una="{ formLabel: UI_LABEL_STYLE }"
  >
    <FormFieldDatePeriod
      name="dueDate"
      :model-value="dueDateValue"
      :min-days="0"
      clearable
      empty-text="No due date"
      @update:model-value="setDueDateValue"
    />
  </NFormField>
</template>
