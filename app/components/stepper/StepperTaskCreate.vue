<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { toTypedSchema } from '@vee-validate/zod'
import { createTaskSchema } from '~~/schemas/tasks/tasks'
import type { TaskImportance, TaskVisibility } from '~~/schemas/tasks/enums'
import type { DisplayUserToUsers } from '~~/types/auth'
import type { ProjectPickerSelection } from '~/components/project/ProjectPicker.vue'
import { createTask } from '~/utils/mutations/tasks/tasks'
import { focusFirstFormFieldError } from '~/utils/inventory/room'
import { displayUserName } from '~/utils/users/display'
import { selfUserQuery } from '~/utils/queries/users'
import { TASK_IMPORTANCE_OPTIONS, TASK_VISIBILITY_OPTIONS, taskOptionLabel } from '~/utils/tasks/options'

const emit = defineEmits<{
  created: [taskSlug: string]
}>()

const STEP1_FIELDS = ['title', 'description', 'visibility', 'importance', 'dueDate'] as const

const items = [
  { title: 'Basics', description: 'Describe the task', icon: 'i-lucide-info', stage: 1 },
  { title: 'Projects', description: 'Link projects', icon: 'i-lucide-folder-kanban', stage: 2 },
  { title: 'People', description: 'Manage roles', icon: 'i-lucide-users', stage: 3 },
  { title: 'Review', description: 'Confirm and create', icon: 'i-lucide-clipboard-check', stage: 4 }
]

const stepper = useTemplateRef('taskStepper')
const { showError } = useFirnToast()
const { mutateAsync: createTaskAsync, isLoading: isCreating } = createTask()

const taskFormSchema = toTypedSchema(
  createTaskSchema.pick({
    title: true,
    description: true,
    visibility: true,
    importance: true,
    dueDate: true
  })
)

const { handleSubmit, validate, errors, resetForm, values } = useForm({
  validationSchema: taskFormSchema,
  initialValues: {
    title: '',
    description: '',
    visibility: 'private' as TaskVisibility,
    importance: 'ordinary' as TaskImportance,
    dueDate: undefined as string | undefined
  },
  keepValuesOnUnmount: true
})

// Title, description, importance and due date are bound by FormFieldsTaskBasics.
const { value: visibilityValue, setValue: setVisibilityValue } = useField<TaskVisibility>('visibility')
const { value: importanceValue } = useField<TaskImportance>('importance')

// Kept with their names for display; only the LIMS ids are sent to the server.
const selectedProjects = ref<ProjectPickerSelection[]>([])
const selectedProjectIds = computed(() => selectedProjects.value.map(project => project.projectId))

function addProject(project: ProjectPickerSelection) {
  if (!selectedProjectIds.value.includes(project.projectId)) selectedProjects.value.push(project)
}

function removeProject(projectId: string) {
  selectedProjects.value = selectedProjects.value.filter(project => project.projectId !== projectId)
}

function projectLabel(project: ProjectPickerSelection) {
  return project.projectName ? `${project.projectId} · ${project.projectName}` : project.projectId
}

// Users are kept as full objects for display; only the firnIds are sent to the server.
const responsibleUsers = ref<DisplayUserToUsers[]>([])
const viewerUsers = ref<DisplayUserToUsers[]>([])

// The creator becomes the managing owner, who is never listed among the people as well.
const { data: self } = useQuery(() => ({ ...selfUserQuery, enabled: import.meta.client }))
const ownFirnIds = computed(() => self.value ? [self.value.firnId] : [])

const visibilityLabel = computed(() => taskOptionLabel(TASK_VISIBILITY_OPTIONS, visibilityValue.value))
const importanceLabel = computed(() => taskOptionLabel(TASK_IMPORTANCE_OPTIONS, importanceValue.value))

async function nextFromStep1() {
  await validate()
  const stageErrors: Record<string, unknown> = {}
  for (const field of STEP1_FIELDS) {
    if (errors.value[field]) stageErrors[field] = errors.value[field]
  }
  if (Object.keys(stageErrors).length > 0) {
    await focusFirstFormFieldError(stageErrors)
    return
  }
  stepper?.value?.nextStep()
}

const onSubmit = handleSubmit(async (formValues) => {
  try {
    const task = await createTaskAsync({
      ...formValues,
      description: formValues.description?.trim() || undefined,
      projectIds: selectedProjectIds.value,
      responsibleFirnIds: responsibleUsers.value.map(user => user.firnId),
      viewerFirnIds: viewerUsers.value.map(user => user.firnId)
    })
    if (!task) return

    resetForm()
    responsibleUsers.value = []
    viewerUsers.value = []
    selectedProjects.value = []
    // Jump directly; looping prevStep() freezes reka-ui's stepper (see StepperInventoryEquipmentAdd).
    stepper?.value?.goToStep(0)
    emit('created', task.slug)
  }
  catch (error) {
    // The mutation's onError already raised a toast; this only guards a network-level throw.
    showError(`Task "${formValues.title}" could not be created: ${error}`, 'Task creation error')
  }
})
</script>

<template>
  <NStepper
    ref="taskStepper"
    :items="items"
  >
    <template #content="{ item }">
      <div :class="UI_STEPPER_CONTENT">
        <!-- Step 1: metadata -->
        <form
          v-if="item.stage === 1"
          class="mx-auto p-4 space-y-4 w-full"
          @submit.prevent="nextFromStep1()"
        >
          <NCard
            title="Task basics"
            description="Give the task a title and decide who may see it."
            card="outline-gray"
            :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
          >
            <FormFieldsTaskBasics />
          </NCard>

          <div class="flex justify-end">
            <NButton
              type="submit"
              label="Next"
              btn="soft-primary hover:outline-primary"
              trailing="i-lucide-arrow-right"
            />
          </div>
        </form>

        <!-- Step 2: projects -->
        <form
          v-else-if="item.stage === 2"
          class="mx-auto p-4 space-y-4 w-full"
          @submit.prevent="stepper?.nextStep()"
        >
          <NCard
            title="Projects"
            description="Optionally link the projects this task belongs to."
            card="outline-gray"
            :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
          >
            <ul
              v-if="selectedProjects.length"
              class="flex flex-wrap gap-2"
            >
              <li
                v-for="project in selectedProjects"
                :key="project.projectId"
                class="max-w-full"
              >
                <NButton
                  size="sm"
                  btn="soft-primary hover:outline-error"
                  leading="i-lucide-folder-kanban"
                  trailing="i-lucide-x"
                  :label="projectLabel(project)"
                  :aria-label="`Remove ${project.projectId}`"
                  @click="removeProject(project.projectId)"
                />
              </li>
            </ul>
            <p
              v-else
              class="text-sm text-muted"
            >
              No projects linked.
            </p>
            <div class="flex justify-end">
              <DialogTaskLinkProject
                :action="addProject"
                :linked-project-ids="selectedProjectIds"
              />
            </div>
          </NCard>

          <div class="flex justify-between">
            <NButton
              type="button"
              label="Previous"
              btn="soft-gray hover:outline-gray"
              leading="i-lucide-arrow-left"
              @click="stepper?.prevStep()"
            />
            <NButton
              type="submit"
              label="Next"
              btn="soft-primary hover:outline-primary"
              trailing="i-lucide-arrow-right"
            />
          </div>
        </form>

        <!-- Step 3: people -->
        <form
          v-else-if="item.stage === 3"
          class="mx-auto p-4 space-y-4 w-full"
          @submit.prevent="stepper?.nextStep()"
        >
          <NCard
            title="People"
            description="You become the managing owner. Optionally assign others to do or follow the work."
            card="outline-gray"
            :una="{ cardDescription: 'text-muted' }"
          >
            <NFormField
              name="visibility"
              label="Visibility"
              :una="{ formLabel: UI_LABEL_STYLE }"
              class="mb-4"
            >
              <FormFieldTaskVisibility
                :model-value="visibilityValue"
                @update:model-value="setVisibilityValue"
              />
            </NFormField>
            <FormFieldTaskPeople
              v-model:responsible="responsibleUsers"
              v-model:viewers="viewerUsers"
              :exclude-firn-ids="ownFirnIds"
              responsible-empty-text="Nobody assigned yet. Colleagues can claim the task later."
            />
          </NCard>

          <div class="flex justify-between">
            <NButton
              type="button"
              label="Previous"
              btn="soft-gray hover:outline-gray"
              leading="i-lucide-arrow-left"
              @click="stepper?.prevStep()"
            />
            <NButton
              type="submit"
              label="Next"
              btn="soft-primary hover:outline-primary"
              trailing="i-lucide-arrow-right"
            />
          </div>
        </form>

        <!-- Step 4: review and confirmation -->
        <form
          v-else-if="item.stage === 4"
          class="mx-auto p-4 space-y-4 w-full"
          @submit.prevent="onSubmit()"
        >
          <NCard
            title="Review"
            description="Confirm the most important values before creating the task."
            card="soft-gray"
            :una="{ cardDescription: 'text-muted' }"
          >
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4 text-sm">
              <div>
                <p :class="[UI_LABEL_STYLE, 'mb-0.5']">
                  Title
                </p>
                <p class="font-medium">
                  {{ values.title || '—' }}
                </p>
              </div>
              <div>
                <p :class="[UI_LABEL_STYLE, 'mb-0.5']">
                  Importance
                </p>
                <p class="font-medium">
                  {{ importanceLabel }}
                </p>
              </div>
              <div>
                <p :class="[UI_LABEL_STYLE, 'mb-0.5']">
                  Due date
                </p>
                <p class="font-medium">
                  {{ values.dueDate || '—' }}
                </p>
              </div>
              <div>
                <p :class="[UI_LABEL_STYLE, 'mb-0.5']">
                  Visibility
                </p>
                <p class="font-medium">
                  {{ visibilityLabel }}
                </p>
              </div>
              <div>
                <p :class="[UI_LABEL_STYLE, 'mb-0.5']">
                  Projects
                </p>
                <p class="font-medium">
                  {{ selectedProjectIds.length ? selectedProjectIds.join(', ') : '—' }}
                </p>
              </div>
              <div>
                <p :class="[UI_LABEL_STYLE, 'mb-0.5']">
                  Responsible
                </p>
                <p class="font-medium">
                  {{ responsibleUsers.length ? responsibleUsers.map(displayUserName).join(', ') : '—' }}
                </p>
              </div>
              <div>
                <p :class="[UI_LABEL_STYLE, 'mb-0.5']">
                  Viewers
                </p>
                <p class="font-medium">
                  {{ viewerUsers.length ? viewerUsers.map(displayUserName).join(', ') : '—' }}
                </p>
              </div>
            </div>
          </NCard>

          <div class="flex justify-between">
            <NButton
              type="button"
              label="Previous"
              btn="soft-gray hover:outline-gray"
              leading="i-lucide-arrow-left"
              @click="stepper?.prevStep()"
            />
            <NButton
              type="submit"
              label="Create task"
              btn="soft-primary hover:outline-primary"
              trailing="i-lucide-clipboard-plus"
              :loading="isCreating"
            />
          </div>
        </form>
      </div>
    </template>
  </NStepper>
</template>
