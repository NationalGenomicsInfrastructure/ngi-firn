<script setup lang="ts">
import { formatDate } from '~/utils/dates/formatting'
import { TASK_IMPORTANCE_OPTIONS, taskOptionLabel } from '~/utils/tasks/options'
import { isStepCode, normalizeBarcode } from '~~/schemas/inventory/barcode'
import { findStepByCode } from '~~/schemas/tasks/stepCode'
import { stepNumbers, stepSummary } from '~/utils/tasks/steps'
import { groupActivationsByTask, heldStepCount, planNeedsReconciliation, type Plan } from '~/utils/tasks/plans'

/*
 * The Plans tab: the tasks in which the user has unfinished activated work, and carrying out the one
 * that is open.
 */

export interface OpenPlan {
  taskSlug: string
  title: string
  /* The last recording here finished an activation. */
  finished: boolean
}

/* Held by the page: tab panels unmount when hidden. */
const opened = defineModel<OpenPlan | null>('opened', { required: true })

const { state, asyncStatus, refetch } = useMyActivations()
const drafts = useActivationDrafts()

// Only once a request has just been answered: a cached list may predate work that another tab on
// this device already holds ticks for.
watch(asyncStatus, (status, previous) => {
  if (previous === 'loading' && status === 'idle' && state.value.status === 'success') drafts.prune(state.value.data)
})

const plans = computed(() => groupActivationsByTask(state.value.data ?? []))

const current = computed(() => plans.value.find(plan => plan.taskSlug === opened.value?.taskSlug))

const { showWarning, showInfo } = useFirnToast()

/*
 * A step code from the printed checklist ticks that step as done. Only the tick is set: the Record
 * button and its summary still decide, and steps that are not scanned stay unmarked.
 */
function onStepScanned(raw: string) {
  const code = normalizeBarcode(raw)
  const found = isStepCode(code) ? findStepByCode(state.value.data ?? [], code) : null
  if (!found) {
    showWarning('This is not a step code of your open work. Was the step already recorded?', 'Code not recognised')
    return
  }
  const { activation, stepId } = found
  const step = activation.steps.find(candidate => candidate.stepId === stepId)!
  if (activation.taskSlug !== opened.value?.taskSlug) {
    showWarning(`That step belongs to another task: ${stepSummary(step)}.`, 'Wrong task')
    return
  }
  if (step.state !== 'held' || !activation.actions.record) {
    showWarning(`#${stepNumbers(activation.steps).get(stepId)} cannot be recorded now.`, 'Step not open')
    return
  }
  drafts.setMarks(activation, { ...drafts.draftOf(activation).marks, [stepId]: 'completed' })
  showInfo(`#${stepNumbers(activation.steps).get(stepId)} ${stepSummary(step)}`, 'Marked done')
}

function open(plan: Plan) {
  opened.value = { taskSlug: plan.taskSlug, title: plan.task.title, finished: false }
}

function markFinished(taskSlug: string) {
  if (opened.value?.taskSlug === taskSlug) opened.value = { ...opened.value, finished: true }
}
</script>

<template>
  <div class="space-y-4">
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load your work"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <NButton
      v-if="state.status === 'error'"
      size="lg"
      btn="soft-gray hover:outline-gray"
      leading="i-lucide-rotate-ccw"
      label="Try again"
      :loading="asyncStatus === 'loading'"
      @click="refetch()"
    />

    <p
      v-if="!state.data && state.status !== 'error'"
      class="text-center text-muted"
    >
      Loading your work...
    </p>

    <!-- One task -->
    <template v-else-if="state.data && opened">
      <div class="flex items-center gap-3">
        <NButton
          icon
          size="lg"
          btn="soft-gray hover:outline-gray"
          label="i-lucide-arrow-left"
          aria-label="Back to your tasks"
          @click="opened = null"
        />
        <h5 class="min-w-0 flex-1 text-lg font-semibold break-words">
          {{ current?.task.title ?? opened.title }}
        </h5>
      </div>

      <template v-if="current">
        <BarcodeInventoryScanner
          v-if="current.activations.some(activation => activation.actions.record)"
          large
          clear-on-scan
          placeholder="Scan a step code from your checklist"
          @scanned="onStepScanned"
        />
        <ScanActivation
          v-for="activation in current.activations"
          :key="activation.activationId"
          :activation="activation"
          :sticky="current.activations.length === 1"
          :on-finished="() => markFinished(activation.taskSlug)"
          :class="current.activations.length > 1 ? 'rounded-lg border border-muted p-3' : undefined"
        />
      </template>
      <p
        v-else-if="asyncStatus === 'loading'"
        class="text-center text-muted"
      >
        Refreshing...
      </p>
      <NAlert
        v-else
        :alert="opened.finished ? 'border-success' : 'border-gray'"
        :title="opened.finished ? 'All steps recorded' : 'Nothing left for you here'"
        :description="opened.finished
          ? 'There is nothing more to do for you in this task.'
          : 'This work was recorded, cancelled or handed over elsewhere.'"
        :icon="opened.finished ? 'i-lucide-circle-check' : 'i-lucide-info'"
      />

      <div class="flex justify-center">
        <NButton
          btn="ghost-gray"
          leading="i-lucide-external-link"
          label="Open the task page"
          :to="`/tasks/details/${encodeURIComponent(opened.taskSlug)}/work`"
        />
      </div>
    </template>

    <!-- The list -->
    <template v-else-if="state.data">
      <ul
        v-if="plans.length"
        class="space-y-3"
      >
        <li
          v-for="plan in plans"
          :key="plan.taskSlug"
        >
          <button
            type="button"
            class="flex min-h-20 w-full items-center gap-3 rounded-lg border border-muted p-4 text-left hover:border-primary"
            @click="open(plan)"
          >
            <span class="min-w-0 flex-1 space-y-1">
              <span class="block text-lg font-semibold break-words">{{ plan.task.title }}</span>
              <span class="flex flex-wrap items-center gap-2 text-sm text-muted">
                <span>{{ heldStepCount(plan) }} {{ heldStepCount(plan) === 1 ? 'step' : 'steps' }} to record</span>
                <span v-if="plan.task.dueDate">· due {{ formatDate(plan.task.dueDate, { relative: true }) }}</span>
                <NBadge
                  v-if="plan.task.importance === 'important'"
                  :label="taskOptionLabel(TASK_IMPORTANCE_OPTIONS, plan.task.importance)"
                  icon="i-lucide-flag"
                  badge="solid-primary"
                />
                <NBadge
                  v-if="planNeedsReconciliation(plan)"
                  label="Needs reconciliation"
                  icon="i-lucide-triangle-alert"
                  badge="solid-error"
                />
              </span>
            </span>
            <NIcon
              name="i-lucide-chevron-right"
              class="shrink-0 text-2xl text-muted"
            />
          </button>
        </li>
      </ul>
      <div
        v-else
        class="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-300 dark:border-gray-700 p-8 text-center text-muted"
      >
        <NIcon
          name="i-lucide-calendar-clock"
          class="text-4xl"
        />
        <p class="font-medium">
          No active work
        </p>
        <p class="text-sm">
          Activate steps on a task page; they appear here until recorded.
        </p>
      </div>
    </template>
  </div>
</template>
