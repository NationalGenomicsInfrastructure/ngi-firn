import { defineQueryOptions } from '@pinia/colada'
import type { ContainerMoveTarget, ItemMoveTarget } from '~~/types/inventory'
import type { PlanningMoveTargetsSchemaInput } from '~~/schemas/tasks/steps'
import type { DisplayTaskStep } from '~~/types/productivity'
import { TASKS_QUERY_KEYS } from '~/utils/queries/tasks/tasks'

// Every step of a task in checklist order
export const taskStepsQuery = defineQueryOptions(
  (taskSlug: string) => ({
    key: TASKS_QUERY_KEYS.steps(taskSlug),
    query: (): Promise<DisplayTaskStep[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.steps.list.query({ taskSlug })
    }
  })
)

// Destinations of a planned move or placement. Keyed under the task, so every change of its steps
// refreshes them. The key sorts slugs so selection order is irrelevant.
export const planningMoveTargetsQuery = defineQueryOptions(
  (input: PlanningMoveTargetsSchemaInput & { taskSlug: string }) => ({
    key: [...TASKS_QUERY_KEYS.detail(input.taskSlug), 'move-targets', input.targetKind, ...[...input.slugs].sort()],
    query: (): Promise<(ItemMoveTarget | ContainerMoveTarget)[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.tasks.steps.planningMoveTargets.query(input)
    }
  })
)
