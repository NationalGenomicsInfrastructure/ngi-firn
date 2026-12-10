import { defineQueryOptions } from '@pinia/colada'
import type { DisplayLandingPage } from '~~/types/dashboard'

export const DASHBOARD_QUERY_KEYS = {
  root: ['dashboard'] as const,
  landingPage: () => [...DASHBOARD_QUERY_KEYS.root, 'landing-page'] as const
} as const

// The current user's landing page widgets, in their order. Use it through useMyLandingPage().
export const landingPageQuery = defineQueryOptions<DisplayLandingPage>({
  key: DASHBOARD_QUERY_KEYS.landingPage(),
  query: () => {
    const { $trpc } = useNuxtApp()
    return $trpc.dashboard.getLandingPage.query()
  }
})
