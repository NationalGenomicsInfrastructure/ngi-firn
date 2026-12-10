import { useQuery } from '@pinia/colada'
import { landingPageQuery } from '~/utils/queries/dashboard'

/*
 * The current user's landing page widgets. One composable so that every observer agrees on
 * `enabled` (docs/trpc.md, "one `enabled` per query key").
 */
export function useMyLandingPage() {
  return useQuery(() => ({
    ...landingPageQuery,
    enabled: import.meta.client
  }))
}
