import { useQuery } from '@pinia/colada'
import { myTaskActivationsQuery } from '~/utils/queries/tasks/activations'

/*
 * The current user's unfinished work. One composable so that every observer agrees on `enabled`
 * (docs/trpc.md, "one `enabled` per query key").
 */
export function useMyActivations() {
  return useQuery(() => ({
    ...myTaskActivationsQuery,
    enabled: import.meta.client
  }))
}
