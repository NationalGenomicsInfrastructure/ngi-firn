import { defineMutation, useMutation, useQueryCache } from '@pinia/colada'
import type {
  CreateTaskSchemaInput,
  SetSharingSchemaInput,
  TaskBySlugSchemaInput,
  TaskProjectLinkSchemaInput,
  TransferOwnershipSchemaInput,
  UpdateTaskMetadataSchemaInput
} from '~~/schemas/tasks/tasks'
import type { DisplayTask } from '~~/types/productivity'
import { TASKS_QUERY_KEYS } from '~/utils/queries/tasks/tasks'
import { applyTask, cachedSteps, inventoryRefsOf, invalidatePhysical, isConflictError } from '~/utils/mutations/tasks/cache'

/*
 * Mutations of the task aggregate (tasks.* procedures).
 *
 * Only updateTaskMetadata is optimistic. Sharing, lifecycle and responsibility changes are
 * server-confirmed: the server checks them against live activations and policies, so the cache
 * is written from the response instead of being guessed.
 */

type TaskScoped<T> = T & { taskSlug: string }

type TaskDetailContext = { previous: DisplayTask | undefined }

const { showSuccess, showError, showWarning } = useFirnToast()

export const createTask = defineMutation(() => {
  const { mutate, ...mutation } = useMutation({
    mutation: (input: CreateTaskSchemaInput) => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.create.mutate(input)
    },
    onError(error: Error) {
      showError(error.message, 'Task could not be created')
    },
    onSuccess(task) {
      applyTask(task)
      showSuccess(`Task "${task.title}" has been created.`, 'Task created')
      navigateTo(`/tasks/details/${encodeURIComponent(task.slug)}/steps`)
    }
  })
  return { createTask: mutate, ...mutation }
})

export const updateTaskMetadata = defineMutation(() => {
  const { mutate, ...mutation } = useMutation({
    mutation: (input: TaskScoped<UpdateTaskMetadataSchemaInput>) => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.updateMetadata.mutate(input)
    },
    onMutate({ taskSlug, expectedEditVersion: _version, ...patch }): TaskDetailContext {
      const queryCache = useQueryCache()
      const key = TASKS_QUERY_KEYS.detail(taskSlug)
      const previous = queryCache.getQueryData<DisplayTask>(key)
      if (previous) {
        const defined = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined))
        queryCache.cancelQueries({ key, exact: true })
        queryCache.setQueryData(key, { ...previous, ...defined })
      }
      return { previous }
    },
    onError(error: Error, input, context) {
      const queryCache = useQueryCache()
      if (context.previous) queryCache.setQueryData(TASKS_QUERY_KEYS.detail(input.taskSlug), context.previous)
      if (isConflictError(error)) {
        queryCache.invalidateQueries({ key: TASKS_QUERY_KEYS.detail(input.taskSlug), exact: true })
        showWarning('A colleague edited this task in the meantime. It has been reloaded; please apply your change again.', 'Task changed')
        return
      }
      showError(error.message, 'Task could not be updated')
    },
    onSuccess(task) {
      applyTask(task)
      showSuccess(`Task "${task.title}" has been updated.`, 'Task updated')
    }
  })
  /*
   * Pass `expectedEditVersion` as the task's editVersion at the moment the user started editing
   * (captured by the form). It is not defaulted from the cache: a refetch during editing would
   * silently accept a colleague's change, and a second quick save would conflict with the first.
   */
  return { updateTaskMetadata: mutate, ...mutation }
})

export const setTaskSharing = defineMutation(() => {
  const { mutate, ...mutation } = useMutation({
    mutation: (input: TaskScoped<SetSharingSchemaInput>) => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.setSharing.mutate(input)
    },
    onError(error: Error) {
      showError(error.message, 'Sharing could not be changed')
    },
    onSuccess(task) {
      showSuccess(`Sharing of "${task.title}" has been updated.`, 'Sharing updated')
    },
    onSettled(task, _error, input) {
      // Membership decides which listings contain the task, and the caller may have lost access.
      if (task) applyTask(task)
      else useQueryCache().invalidateQueries({ key: TASKS_QUERY_KEYS.detail(input.taskSlug), exact: true })
    }
  })
  return { setTaskSharing: mutate, ...mutation }
})

/*
 * Link and unlink share one shape. Both are server-confirmed: the server resolves the project in
 * the projects DB, and the project's task listing (under lists()) has to follow either way.
 */
function defineTaskProjectLink(procedure: 'linkProject' | 'unlinkProject') {
  const linking = procedure === 'linkProject'
  return () => useMutation({
    mutation: (input: TaskScoped<TaskProjectLinkSchemaInput>) => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks[procedure].mutate(input)
    },
    onSuccess(task, input) {
      // Before applyTask: the details page must see the project details as refetching, not as missing.
      useQueryCache().invalidateQueries({ key: TASKS_QUERY_KEYS.projects(input.taskSlug), exact: true })
      applyTask(task)
      showSuccess(
        `Project "${input.projectId}" has been ${linking ? 'linked to' : 'unlinked from'} "${task.title}".`,
        linking ? 'Project linked' : 'Project unlinked'
      )
    },
    onError(error: Error, input) {
      showError(error.message, linking ? 'Project could not be linked' : 'Project could not be unlinked')
      // A refused change (e.g. the owner changed meanwhile) means the shown task is outdated.
      useQueryCache().invalidateQueries({ key: TASKS_QUERY_KEYS.detail(input.taskSlug) })
    }
  })
}

const useLinkTaskProject = defineTaskProjectLink('linkProject')

export const linkTaskProject = defineMutation(() => {
  const { mutate, ...mutation } = useLinkTaskProject()
  return { linkTaskProject: mutate, ...mutation }
})

const useUnlinkTaskProject = defineTaskProjectLink('unlinkProject')

export const unlinkTaskProject = defineMutation(() => {
  const { mutate, ...mutation } = useUnlinkTaskProject()
  return { unlinkTaskProject: mutate, ...mutation }
})

export const transferTaskOwnership = defineMutation(() => {
  const { mutate, ...mutation } = useMutation({
    mutation: (input: TaskScoped<TransferOwnershipSchemaInput>) => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.transferOwnership.mutate(input)
    },
    onError(error: Error) {
      showError(error.message, 'Ownership could not be transferred')
    },
    onSuccess(task) {
      applyTask(task)
      const owner = task.managingOwner.kind === 'user' ? task.managingOwner.user.name : 'a new owner'
      showSuccess(`"${task.title}" is now managed by ${owner}.`, 'Ownership transferred')
    }
  })
  return { transferTaskOwnership: mutate, ...mutation }
})

/*
 * Lifecycle and responsibility mutations share one shape: { taskSlug } in, DisplayTask out.
 * Cancelling also cancels the task's open steps on the server, so its checklist is refreshed too.
 */
function defineTaskTransition(
  procedure: 'finalize' | 'cancel' | 'claim' | 'releaseResponsibility',
  messages: { success: (task: DisplayTask) => string, successTitle: string, errorTitle: string },
  refreshSteps = false
) {
  return () => useMutation({
    mutation: (input: TaskBySlugSchemaInput) => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks[procedure].mutate(input)
    },
    onError(error: Error) {
      showError(error.message, messages.errorTitle)
    },
    onSuccess(task) {
      applyTask(task)
      showSuccess(messages.success(task), messages.successTitle)
    },
    onSettled(_task, error, input) {
      const queryCache = useQueryCache()
      // A refused transition (e.g. claimed by someone else first) means the shown task is outdated.
      if (error) queryCache.invalidateQueries({ key: TASKS_QUERY_KEYS.detail(input.taskSlug), exact: true })
      if (refreshSteps) queryCache.invalidateQueries({ key: TASKS_QUERY_KEYS.steps(input.taskSlug), exact: true })
    }
  })
}

const useFinalizeTask = defineTaskTransition('finalize', {
  success: task => `Task "${task.title}" has been finalized.`,
  successTitle: 'Task finalized',
  errorTitle: 'Task could not be finalized'
})

export const finalizeTask = defineMutation(() => {
  const { mutate, ...mutation } = useFinalizeTask()
  return { finalizeTask: mutate, ...mutation }
})

/*
 * Delete a draft or closed task with its steps, activations and the objects it registered but never
 * received. The caller navigates away; the detail cache is left alone so the open page does not
 * refetch a task that is gone. Pass `title` for the message.
 */
export const deleteTask = defineMutation(() => {
  const { mutate, ...mutation } = useMutation({
    mutation: ({ taskSlug }: TaskBySlugSchemaInput & { title: string }) => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.delete.mutate({ taskSlug })
    },
    onError(error: Error, input) {
      showError(error.message, 'Task could not be deleted')
      useQueryCache().invalidateQueries({ key: TASKS_QUERY_KEYS.detail(input.taskSlug), exact: true })
    },
    onSuccess(_result, input) {
      // Unreceived objects registered by the task's steps were removed from the inventory.
      invalidatePhysical(inventoryRefsOf(cachedSteps(input.taskSlug)))
      useQueryCache().invalidateQueries({ key: TASKS_QUERY_KEYS.lists() })
      showSuccess(`Task "${input.title}" has been deleted.`, 'Task deleted')
    }
  })
  return { deleteTask: mutate, ...mutation }
})

const useCancelTask = defineTaskTransition('cancel', {
  success: task => `Task "${task.title}" has been cancelled.`,
  successTitle: 'Task cancelled',
  errorTitle: 'Task could not be cancelled'
}, true)

export const cancelTask = defineMutation(() => {
  const { mutate, ...mutation } = useCancelTask()
  return { cancelTask: mutate, ...mutation }
})

const useClaimTask = defineTaskTransition('claim', {
  success: task => `You are now responsible for "${task.title}".`,
  successTitle: 'Task claimed',
  errorTitle: 'Task could not be claimed'
})

export const claimTask = defineMutation(() => {
  const { mutate, ...mutation } = useClaimTask()
  return { claimTask: mutate, ...mutation }
})

const useReleaseTaskResponsibility = defineTaskTransition('releaseResponsibility', {
  success: task => `You are no longer responsible for "${task.title}".`,
  successTitle: 'Responsibility released',
  errorTitle: 'Responsibility could not be released'
})

export const releaseTaskResponsibility = defineMutation(() => {
  const { mutate, ...mutation } = useReleaseTaskResponsibility()
  return { releaseTaskResponsibility: mutate, ...mutation }
})
