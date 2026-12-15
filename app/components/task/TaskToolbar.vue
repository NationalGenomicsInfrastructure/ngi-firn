<script setup lang="ts">
import type { DisplayTask } from '~~/types/productivity'
import {
  cancelTask,
  claimTask,
  deleteTask,
  finalizeTask,
  releaseTaskResponsibility
} from '~/utils/mutations/tasks/tasks'

/*
 * The toolbar of a task's page. It shows what the server offers the current user (task.actions) and
 * holds no rules of its own: new restrictions belong in server/auth/taskPolicy.ts.
 */

const props = defineProps<{
  task: DisplayTask
}>()

const actions = computed(() => props.task.actions)
const hasActions = computed(() => Object.keys(actions.value).length > 0)
/* Why offered actions are refused for now; several may share a reason. */
const blockedReasons = computed(() =>
  [...new Set(Object.values(actions.value).flatMap(action => action.blockedReason ?? []))]
)

const { mutateAsync: finalizeAsync, isLoading: isFinalizing } = finalizeTask()
const { mutateAsync: claimAsync, isLoading: isClaiming } = claimTask()
const { mutateAsync: releaseAsync, isLoading: isReleasing } = releaseTaskResponsibility()
const { mutateAsync: cancelAsync, isLoading: isCancelling } = cancelTask()
const { mutateAsync: deleteAsync, isLoading: isDeleting } = deleteTask()

const input = computed(() => ({ taskSlug: props.task.slug }))

/* For buttons without a dialog: the mutation reports failures itself. */
function run(action: () => Promise<unknown>) {
  action().catch(() => {})
}

async function release() {
  const updated = await releaseAsync(input.value)
  // Giving up a private task can take away the right to see it; do not stay on a dead page.
  if (updated.visibility === 'private' && updated.viewerRole === 'public') {
    await navigateTo('/tasks')
  }
}

async function remove() {
  await deleteAsync({ ...input.value, title: props.task.title })
  await navigateTo('/tasks/archive')
}
</script>

<template>
  <div v-if="hasActions">
    <PageToolbar label="Task actions">
      <!-- At most one of these is offered at a time: the likely next step of the task. -->
      <template
        v-if="actions.finalize || actions.activate || actions.claim"
        #lead
      >
        <NButton
          v-if="actions.finalize"
          size="sm"
          btn="solid-primary"
          leading="i-lucide-list-check"
          label="Finalize"
          :loading="isFinalizing"
          :disabled="isFinalizing"
          @click="run(() => finalizeAsync(input))"
        />
        <DialogTaskActivate
          v-if="actions.activate"
          :task="task"
          :blocked="!!actions.activate.blockedReason"
        />
        <NButton
          v-if="actions.claim"
          size="sm"
          btn="solid-primary"
          leading="i-lucide-hand"
          label="Claim task"
          :loading="isClaiming"
          :disabled="isClaiming"
          @click="run(() => claimAsync(input))"
        />
      </template>

      <DialogTaskEdit
        v-if="actions.edit"
        :task="task"
      />
      <DialogTaskPeople
        v-if="actions.setSharing"
        :task="task"
      />
      <template v-if="actions.releaseResponsibility">
        <DialogConfirmAction
          v-if="task.visibility === 'private'"
          title="Release responsibility"
          description="This task is private: giving up responsibility also gives up your access to it."
          trigger-label="Release responsibility"
          confirm-label="Release"
          icon="i-lucide-user-round-minus"
          :loading="isReleasing"
          :disabled="!!actions.releaseResponsibility.blockedReason"
          :action="release"
        />
        <NButton
          v-else
          size="sm"
          btn="soft-gray hover:outline-gray"
          leading="i-lucide-user-round-minus"
          label="Release responsibility"
          :loading="isReleasing"
          :disabled="isReleasing || !!actions.releaseResponsibility.blockedReason"
          @click="run(release)"
        />
      </template>

      <template
        v-if="actions.cancel || actions.delete"
        #end
      >
        <DialogConfirmAction
          v-if="actions.cancel"
          title="Cancel task"
          :description="`Cancel “${task.title}”? Its steps can then no longer be changed or carried out. This cannot be undone.`"
          trigger-label="Cancel task"
          confirm-label="Cancel task"
          icon="i-lucide-ban"
          trigger-btn="soft-error hover:outline-error"
          confirm-btn="soft-error hover:outline-error"
          :loading="isCancelling"
          :disabled="!!actions.cancel.blockedReason"
          :action="() => cancelAsync(input)"
        />
        <DialogConfirmAction
          v-if="actions.delete"
          title="Delete task"
          :description="`Delete “${task.title}” with all its steps and activations? Objects it registered that were never received are removed from the inventory. This cannot be undone.`"
          trigger-label="Delete task"
          confirm-label="Delete task"
          icon="i-lucide-trash-2"
          trigger-btn="soft-error hover:outline-error"
          confirm-btn="soft-error hover:outline-error"
          :loading="isDeleting"
          :disabled="!!actions.delete.blockedReason"
          :action="remove"
        />
      </template>
    </PageToolbar>
    <!-- Below the strip, so the reasons do not stretch it. -->
    <p
      v-for="reason in blockedReasons"
      :key="reason"
      class="ml-2 mt-1.5 text-xs text-muted"
    >
      {{ reason }}
    </p>
  </div>
</template>
