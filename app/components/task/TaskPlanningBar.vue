<script setup lang="ts">
import { removeTaskStep } from '~/utils/mutations/tasks/steps'
import { stepSummary } from '~/utils/tasks/steps'

/*
 * Shown on every page while this tab plans a task in the inventory. It has to be hard to miss: the
 * pages below look exactly like the live ones, but what is done on them is planned, not done.
 */
const { session, isPlanning, task, steps, isUnavailable, finish } = usePlanningSession()
const { showInfo } = useFirnToast()

const isOpen = ref(false)
const { mutateAsync: removeAsync, isLoading: isRemoving } = removeTaskStep()

const count = computed(() => steps.value?.length ?? task.value?.progress.total ?? 0)

// Planning cannot go on once the task is gone or can no longer be planned.
watch(isUnavailable, (unavailable) => {
  if (!unavailable) return
  finish()
  showInfo('The task can no longer be planned, so planning has ended.', 'Planning ended')
})

async function done() {
  const slug = session.value?.taskSlug
  finish()
  if (slug) await navigateTo(`/tasks/details/${encodeURIComponent(slug)}/steps`)
}
</script>

<template>
  <section
    v-if="isPlanning && session"
    aria-label="Planning mode"
    class="sticky top-0 z-30 border-b-4 border-amber-500 bg-amber-100 text-amber-950 shadow-md dark:bg-amber-950 dark:text-amber-100"
  >
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
      <NIcon
        name="i-lucide-clipboard-pen"
        class="text-xl shrink-0"
      />
      <div class="min-w-0 flex-1">
        <p class="font-semibold break-words">
          Planning “{{ session.title }}”
          <span class="font-normal">· {{ count }} {{ count === 1 ? 'step' : 'steps' }}</span>
        </p>
        <p class="text-sm">
          What you do here is added to the task. Nothing in the inventory is changed yet.
        </p>
      </div>
      <NButton
        size="sm"
        btn="soft-gray hover:outline-gray"
        :leading="isOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
        :label="isOpen ? 'Hide steps' : 'Show steps'"
        :aria-expanded="isOpen"
        @click="isOpen = !isOpen"
      />
      <NButton
        size="sm"
        btn="solid-primary"
        leading="i-lucide-check"
        label="Done, back to task"
        @click="done"
      />
    </div>

    <div
      v-if="isOpen"
      class="border-t border-amber-300 bg-background px-4 py-2 text-default dark:border-amber-800"
    >
      <p
        v-if="!steps?.length"
        class="py-2 text-sm text-muted"
      >
        No steps yet.
      </p>
      <ol
        v-else
        class="max-h-64 divide-y divide-muted overflow-y-auto"
      >
        <li
          v-for="(step, index) in steps"
          :key="step.stepId"
          class="flex items-center gap-3 py-1.5"
        >
          <span class="w-6 shrink-0 text-sm font-semibold text-muted">{{ index + 1 }}</span>
          <span class="min-w-0 flex-1 truncate">{{ stepSummary(step) }}</span>
          <NButton
            v-if="step.actions?.remove"
            icon
            size="xs"
            btn="ghost-gray hover:soft-error"
            label="i-lucide-trash-2"
            aria-label="Remove step"
            :title="step.actions.remove.blockedReason ?? undefined"
            :disabled="!!step.actions.remove.blockedReason || isRemoving"
            @click="removeAsync({ taskSlug: session.taskSlug, stepId: step.stepId }).catch(() => {})"
          />
        </li>
      </ol>
    </div>
  </section>
</template>
