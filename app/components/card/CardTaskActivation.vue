<script setup lang="ts">
import type { DisplayTask, DisplayTaskActivation } from '~~/types/productivity'
import { isTerminalStepState } from '~~/schemas/tasks/enums'
import { formatDate } from '~/utils/dates/formatting'
import { TASK_ACTIVATION_STATE_META, TASK_STEP_STATE_META } from '~/utils/tasks/meta'

/*
 * One activation: who carries it out, how far it got, and what the server offers the current user
 * to do with it (activation.actions).
 */

const props = defineProps<{
  task: DisplayTask
  activation: DisplayTaskActivation
  numbers: Map<string, number>
}>()

const stateMeta = computed(() => TASK_ACTIVATION_STATE_META[props.activation.state])
const actions = computed(() => props.activation.actions)
const hasActions = computed(() => Object.keys(actions.value).length > 0)
const blockedReasons = computed(() =>
  [...new Set(Object.values(actions.value).flatMap(action => action.blockedReason ?? []))]
)

const resolved = computed(() => props.activation.steps.filter(step => isTerminalStepState(step.state)).length)
const released = computed(() => props.activation.releasedStepIds.length)

/* Unfinished work is shown step by step; closed work only on request. */
const isClosed = computed(() => props.activation.state === 'finished' || props.activation.state === 'cancelled')
const expanded = ref(false)
</script>

<template>
  <article class="rounded-md border border-muted p-4 space-y-3">
    <header class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <NBadge
        :label="stateMeta.label"
        :icon="stateMeta.icon"
        :badge="stateMeta.badge"
      />
      <IndicatorUserAvatar
        :user="activation.executor"
        size="2"
      />
      <p class="text-xs text-muted">
        Activated {{ formatDate(activation.createdAt, { time: true }) }} ·
        {{ resolved }} of {{ activation.steps.length }} resolved<template v-if="released">
          · {{ released }} returned to the checklist
        </template>
      </p>
    </header>

    <ul
      v-if="!isClosed || expanded"
      class="divide-y divide-muted"
    >
      <li
        v-for="step in activation.steps"
        :key="step.stepId"
        class="flex flex-wrap items-start justify-between gap-2 py-2"
      >
        <TaskStepLine
          :step="step"
          :number="numbers.get(step.stepId)"
        />
        <NBadge
          :label="TASK_STEP_STATE_META[step.state].label"
          :icon="TASK_STEP_STATE_META[step.state].icon"
          :badge="TASK_STEP_STATE_META[step.state].badge"
        />
      </li>
    </ul>
    <NButton
      v-if="isClosed && activation.steps.length"
      size="xs"
      btn="link-gray"
      :label="expanded ? 'Hide steps' : 'Show steps'"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    />

    <div
      v-if="hasActions"
      class="flex flex-wrap items-center gap-2"
    >
      <DialogTaskRecord
        v-if="actions.record"
        :activation="activation"
        :numbers="numbers"
        :blocked="!!actions.record.blockedReason"
      />
      <DialogTaskReconcile
        v-if="actions.reconcile"
        :activation="activation"
        :numbers="numbers"
        :blocked="!!actions.reconcile.blockedReason"
      />
      <DialogTaskHandover
        v-if="actions.handover"
        :task="task"
        :activation="activation"
        :blocked="!!actions.handover.blockedReason"
      />
      <DialogTaskCancelWork
        v-if="actions.cancel"
        :activation="activation"
        :numbers="numbers"
        :blocked="!!actions.cancel.blockedReason"
      />
      <p
        v-for="reason in blockedReasons"
        :key="reason"
        class="basis-full text-xs text-muted"
      >
        {{ reason }}
      </p>
    </div>
  </article>
</template>
