<script setup lang="ts">
import { ADMIN_TASKS } from '~/utils/dashboard/adminTasks'

// The server offers this widget to administrators only.
const tasks = ADMIN_TASKS.map(task => ({ ...task, summary: task.useSummary() }))

// Tasks with something to say: entries are waiting, or they could not be checked.
const shownTasks = computed(() => tasks.filter(task => task.summary.value.failed || task.summary.value.count))

const isLoading = computed(() => tasks.some(task => !task.summary.value.failed && task.summary.value.count === undefined))

const total = computed(() => tasks.reduce((sum, task) => sum + (task.summary.value.count ?? 0), 0))
</script>

<template>
  <DashboardWidgetFrame
    title="Administrative tasks"
    icon="i-lucide-shield-check"
    :count="isLoading || !total ? undefined : total"
  >
    <ul
      v-if="shownTasks.length"
      class="divide-y divide-muted"
    >
      <li
        v-for="task in shownTasks"
        :key="task.id"
      >
        <NAlert
          v-if="task.summary.value.failed"
          alert="border-error"
          :title="`Could not check: ${task.linkLabel.toLowerCase()}`"
          description="Reload the page to try again."
          icon="i-lucide-alert-circle"
          class="m-3"
        />
        <NLink
          v-else
          :to="task.to"
          class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 transition-colors hover:bg-muted/30"
        >
          <NIcon
            :name="task.icon"
            class="text-xl text-primary-700 dark:text-primary-400"
          />
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-semibold break-words">{{ task.summary.value.label }}</span>
            <span
              v-if="task.summary.value.detail"
              class="mt-0.5 block text-xs text-muted"
            >
              {{ task.summary.value.detail }}
            </span>
          </span>
          <span class="flex items-center gap-1 text-sm font-medium text-primary-700 dark:text-primary-400">
            {{ task.linkLabel }}
            <NIcon name="i-lucide-arrow-right" />
          </span>
        </NLink>
      </li>
    </ul>
    <p
      v-else
      class="p-4 text-center text-sm text-muted"
    >
      {{ isLoading ? 'Checking for pending tasks...' : 'Nothing needs your attention' }}
    </p>
  </DashboardWidgetFrame>
</template>
