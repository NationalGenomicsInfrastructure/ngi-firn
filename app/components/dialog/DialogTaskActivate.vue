<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { TaskDestinationInput } from '~~/schemas/tasks/common'
import type { DisplayTask, DisplayTaskActivationPreviewStep } from '~~/types/productivity'
import { activateTaskSteps } from '~/utils/mutations/tasks/activations'
import { taskActivationPreviewQuery } from '~/utils/queries/tasks/activations'
import { stepNumbers } from '~/utils/tasks/steps'

/*
 * Activate planned steps: tick them, check what stands in the way, resolve it, activate. Every
 * change asks the server again (activations.preview), and Activate waits for an answer without
 * issues on exactly what would be sent.
 */

const props = defineProps<{
  task: DisplayTask
  /* The server offers activation but refuses it for now; the toolbar says why. */
  blocked: boolean
}>()

const isOpen = ref(false)
const view = ref<'select' | 'check'>('select')
/* Null until the steps have arrived and every planned one has been ticked. */
const ticked = ref<Set<string> | null>(null)
const overrides = ref<Record<string, TaskDestinationInput>>({})
const isActivating = ref(false)

const { state: stepsState } = useTaskSteps(() => props.task.slug)
const steps = computed(() => stepsState.value.data ?? [])
const stepById = computed(() => new Map(steps.value.map(step => [step.stepId, step])))
const numbers = computed(() => stepNumbers(steps.value))
const planned = computed(() => steps.value.filter(step => step.state === 'planned'))

/* Tick every planned step and forget the chosen destinations; waits for the steps if need be. */
function reset() {
  ticked.value = stepsState.value.data ? new Set(planned.value.map(step => step.stepId)) : null
  overrides.value = {}
}

watch(() => stepsState.value.data, () => {
  if (isOpen.value && !ticked.value) reset()
})

const requested = computed(() => planned.value.flatMap(step => ticked.value?.has(step.stepId) ? step.stepId : []))

const previewInput = computed(() => {
  const list = Object.entries(overrides.value).map(([stepId, destination]) => ({ stepId, destination }))
  return { taskSlug: props.task.slug, stepIds: requested.value, overrides: list.length ? list : undefined }
})

const { state: previewState, asyncStatus: previewStatus, refetch } = useQuery(() => ({
  ...taskActivationPreviewQuery(previewInput.value),
  // Not while activating: the refresh after success would show every step as already active.
  enabled: isOpen.value && view.value === 'check' && requested.value.length > 0 && !isActivating.value
}))

const preview = computed(() => requested.value.length ? previewState.value.data : undefined)
const canActivate = computed(() =>
  previewState.value.status === 'success' && previewStatus.value === 'idle' && !!preview.value?.activatable
)

function onOpenChange(open: boolean) {
  isOpen.value = open
  view.value = 'select'
  reset()
}

/* Change the ticks; a destination chosen for a step that is no longer ticked is forgotten. */
function setTicked(next: Set<string>) {
  ticked.value = next
  overrides.value = Object.fromEntries(Object.entries(overrides.value).filter(([stepId]) => next.has(stepId)))
}

function toggle(stepId: string, on: boolean) {
  const next = new Set(ticked.value)
  if (on) next.add(stepId)
  else next.delete(stepId)
  setTicked(next)
}

/* Resolving a step that was pulled in makes it a ticked one, so the choice is not forgotten. */
function override(stepId: string, destination: TaskDestinationInput | null) {
  if (destination) ticked.value = new Set([...ticked.value ?? [], stepId])
  const others = Object.entries(overrides.value).filter(([id]) => id !== stepId)
  overrides.value = Object.fromEntries(destination ? [...others, [stepId, destination]] : others)
}

/*
 * The steps leaving `entry` out takes away: itself and what depends on it. A follow-up would come
 * back with the step it follows, so that one goes instead.
 */
function leftOutWith(entry: DisplayTaskActivationPreviewStep): string[] {
  const followed = stepById.value.get(entry.stepId)?.followUpOf
  const base = preview.value?.steps.find(other => other.stepId === followed) ?? entry
  return [base.stepId, ...base.excludeWith]
}

function leaveOut(entry: DisplayTaskActivationPreviewStep) {
  const gone = new Set(leftOutWith(entry))
  setTicked(new Set([...ticked.value ?? []].filter(stepId => !gone.has(stepId))))
}

function leaveOutLabel(entry: DisplayTaskActivationPreviewStep): string {
  const others = leftOutWith(entry).filter(stepId => stepId !== entry.stepId)
  if (!others.length) return 'Leave out'
  return `Leave out (with ${others.map(stepId => `#${numbers.value.get(stepId)}`).join(', ')})`
}

function inclusionNote(entry: DisplayTaskActivationPreviewStep): string | null {
  if (entry.inclusion === 'selected') return null
  const step = stepById.value.get(entry.stepId)
  if (entry.inclusion === 'follow_up') return `Added: follows #${numbers.value.get(step?.followUpOf ?? '')}.`
  const dependents = (preview.value?.steps ?? [])
    .filter(other => stepById.value.get(other.stepId)?.dependsOn.includes(entry.stepId))
    .map(other => `#${numbers.value.get(other.stepId)}`)
  return `Added: needed by ${dependents.join(', ')}.`
}

const { activateTaskStepsAsync } = activateTaskSteps()

async function activate() {
  if (!canActivate.value) return
  const input = previewInput.value
  isActivating.value = true
  await nextTick()
  try {
    await activateTaskStepsAsync(input)
    onOpenChange(false)
    isActivating.value = false
    // Show what was just activated, whichever tab the dialog was opened from.
    await navigateTo(`/tasks/details/${encodeURIComponent(props.task.slug)}/work`)
  }
  catch {
    // Already reported. Someone may have been faster: check again.
    isActivating.value = false
    await nextTick()
    await refetch()
  }
}

const activateLabel = computed(() => {
  const count = preview.value?.steps.length
  if (!count) return 'Activate'
  return `Activate ${count} ${count === 1 ? 'step' : 'steps'}`
})
</script>

<template>
  <NDialog
    :open="isOpen"
    :una="{ dialogContent: '!w-[92vw] !max-w-[42rem]' }"
    @update:open="onOpenChange"
  >
    <template #header>
      <DialogHeading
        title="Activate steps"
        :description="view === 'select'
          ? 'Choose the steps to carry out now. Their inventory is held for you until you record them.'
          : 'Resolve what stands in the way, then activate.'"
        icon="i-lucide-play"
      />
    </template>
    <template #trigger>
      <NButton
        label="Activate"
        size="sm"
        btn="solid-primary"
        leading="i-lucide-play"
        :disabled="blocked"
      />
    </template>

    <div class="p-4 max-h-[60vh] overflow-y-auto">
      <NAlert
        v-if="stepsState.status === 'error'"
        alert="border-error"
        title="Could not load the steps"
        :description="stepsState.error.message"
        icon="i-lucide-alert-circle"
      />
      <p
        v-else-if="!stepsState.data"
        class="text-sm text-muted"
      >
        Loading steps...
      </p>
      <NAlert
        v-else-if="!planned.length"
        alert="border-gray"
        title="Nothing to activate"
        description="Every step of this task is already active or resolved. Plan new steps first."
        icon="i-lucide-list-checks"
      />

      <ul
        v-else-if="view === 'select'"
        class="divide-y divide-muted"
      >
        <li
          v-for="step in planned"
          :key="step.stepId"
          class="flex items-start gap-3 py-3"
        >
          <NCheckbox
            :model-value="ticked?.has(step.stepId) ?? false"
            :aria-label="`Select step ${numbers.get(step.stepId)}`"
            class="mt-1"
            @update:model-value="value => toggle(step.stepId, value === true)"
          />
          <TaskStepLine
            :step="step"
            :number="numbers.get(step.stepId)"
          />
        </li>
      </ul>

      <NAlert
        v-else-if="!requested.length"
        alert="border-gray"
        title="Nothing left to activate"
        description="Every step has been left out. Go back to choose again."
        icon="i-lucide-list-checks"
      />
      <div
        v-else-if="previewState.status === 'error'"
        class="space-y-3"
      >
        <NAlert
          alert="border-error"
          title="Could not check the steps"
          :description="previewState.error.message"
          icon="i-lucide-alert-circle"
        />
        <NButton
          size="sm"
          btn="soft-gray hover:outline-gray"
          label="Start over"
          leading="i-lucide-rotate-ccw"
          @click="onOpenChange(true)"
        />
      </div>
      <p
        v-else-if="!preview"
        class="text-sm text-muted"
      >
        Checking...
      </p>
      <ul
        v-else
        class="divide-y divide-muted"
        :class="{ 'opacity-60': previewStatus === 'loading' }"
      >
        <template
          v-for="entry in preview.steps"
          :key="entry.stepId"
        >
          <TaskActivationCheckStep
            v-if="stepById.get(entry.stepId)"
            :preview="entry"
            :step="stepById.get(entry.stepId)!"
            :numbers="numbers"
            :inclusion-note="inclusionNote(entry)"
            :overridden="!!overrides[entry.stepId]"
            :leave-out-label="leaveOutLabel(entry)"
            @override="destination => override(entry.stepId, destination)"
            @leave-out="leaveOut(entry)"
          />
        </template>
      </ul>
    </div>

    <template #footer>
      <div class="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
        <NButton
          v-if="view === 'check'"
          label="Back"
          btn="soft-gray hover:outline-gray"
          leading="i-lucide-arrow-left"
          :disabled="isActivating"
          @click="view = 'select'"
        />
        <NDialogClose v-else>
          <NButton
            label="Cancel"
            btn="soft-gray hover:outline-gray"
            leading="i-lucide-x"
          />
        </NDialogClose>
        <NButton
          v-if="view === 'select'"
          label="Check"
          btn="solid-primary"
          leading="i-lucide-search-check"
          :disabled="!requested.length"
          @click="view = 'check'"
        />
        <NButton
          v-else
          :label="activateLabel"
          btn="solid-primary"
          leading="i-lucide-play"
          :disabled="!canActivate || isActivating"
          :loading="isActivating"
          @click="activate"
        />
      </div>
    </template>
  </NDialog>
</template>
