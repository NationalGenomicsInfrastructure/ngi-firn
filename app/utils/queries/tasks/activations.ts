import { defineQueryOptions } from '@pinia/colada'
import type { PreviewActivationSchemaInput } from '~~/schemas/tasks/execution'
import type { DisplayMyTaskActivation, DisplayTaskActivation, DisplayTaskActivationPreview } from '~~/types/productivity'
import { TASKS_QUERY_KEYS } from '~/utils/queries/tasks/tasks'

// Every activation of a task
export const taskActivationsQuery = defineQueryOptions(
  (taskSlug: string) => ({
    key: TASKS_QUERY_KEYS.activations(taskSlug),
    query: (): Promise<DisplayTaskActivation[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.activations.list.query({ taskSlug })
    }
  })
)

// One activation of a task
export const taskActivationQuery = defineQueryOptions(
  ({ taskSlug, activationId }: { taskSlug: string, activationId: string }) => ({
    key: TASKS_QUERY_KEYS.activation(taskSlug, activationId),
    query: (): Promise<DisplayTaskActivation> => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.activations.get.query({ taskSlug, activationId })
    }
  })
)

// The current user's unfinished work across all tasks
export const myTaskActivationsQuery = defineQueryOptions({
  key: TASKS_QUERY_KEYS.myActivations(),
  query: (): Promise<DisplayMyTaskActivation[]> => {
    const { $trpc } = useNuxtApp()
    return $trpc.tasks.activations.listMine.query()
  }
})

// What activating a selection would do. It depends on the inventory and on everyone else's work, so
// it is never served from cache; keyed under the task so that step changes refresh it.
export const taskActivationPreviewQuery = defineQueryOptions(
  (input: PreviewActivationSchemaInput & { taskSlug: string }) => ({
    key: [
      ...TASKS_QUERY_KEYS.detail(input.taskSlug),
      'activation-preview',
      [...input.stepIds].sort().join(),
      JSON.stringify([...input.overrides ?? []].sort((a, b) => a.stepId.localeCompare(b.stepId)))
    ],
    query: (): Promise<DisplayTaskActivationPreview> => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.activations.preview.query(input)
    },
    staleTime: 0,
    gcTime: 0
  })
)
