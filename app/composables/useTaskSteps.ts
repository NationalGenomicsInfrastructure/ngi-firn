import { useQuery } from '@pinia/colada'
import { taskStepsQuery } from '~/utils/queries/tasks/steps'

/*
 * A task's checklist on its pages and dialogs. Every observer of the key must go through the same
 * `enabled`: Pinia Colada keeps one set of options per cache entry, the last observer's, so a closed
 * dialog watching with `enabled: false` stops invalidation from refetching for the whole page.
 * Browser only, as the query fails for tasks the user may not read.
 */
export function useTaskSteps(taskSlug: () => string) {
  return useQuery(() => ({
    ...taskStepsQuery(taskSlug()),
    enabled: import.meta.client
  }))
}
