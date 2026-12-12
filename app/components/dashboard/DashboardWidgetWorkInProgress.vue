<script setup lang="ts">
import { formatDate } from '~/utils/dates/formatting'
import { groupActivationsByTask, heldStepCount, planNeedsReconciliation } from '~/utils/tasks/plans'

const { state } = useMyActivations()

const plans = computed(() => groupActivationsByTask(state.value.data ?? []))
</script>

<template>
  <DashboardWidgetFrame
    title="My work in progress"
    icon="i-lucide-calendar-clock"
  >
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load your work"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
      class="m-3"
    />
    <p
      v-else-if="!state.data"
      class="p-4 text-center text-sm text-muted"
    >
      Loading your work...
    </p>
    <p
      v-else-if="!plans.length"
      class="p-4 text-center text-sm text-muted"
    >
      No active work
    </p>
    <ul
      v-else
      class="divide-y divide-muted"
    >
      <li
        v-for="plan in plans"
        :key="plan.taskSlug"
      >
        <NLink
          :to="`/tasks/details/${encodeURIComponent(plan.taskSlug)}/work`"
          class="block px-4 py-2 transition-colors hover:bg-muted/30"
        >
          <span class="block text-sm font-semibold break-words">{{ plan.task.title }}</span>
          <span class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span>{{ heldStepCount(plan) }} {{ heldStepCount(plan) === 1 ? 'step' : 'steps' }} to record</span>
            <span v-if="plan.task.dueDate">due {{ formatDate(plan.task.dueDate, { relative: true }) }}</span>
            <NBadge
              v-if="planNeedsReconciliation(plan)"
              label="Needs reconciliation"
              icon="i-lucide-triangle-alert"
              badge="solid-error"
            />
          </span>
        </NLink>
      </li>
    </ul>
  </DashboardWidgetFrame>
</template>
