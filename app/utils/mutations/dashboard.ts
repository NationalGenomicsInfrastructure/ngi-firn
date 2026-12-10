import { defineMutation, useMutation, useQueryCache } from '@pinia/colada'
import type { UpdateLandingPageInput } from '~~/schemas/dashboard'
import { DASHBOARD_QUERY_KEYS } from '~/utils/queries/dashboard'

// Notifications
const { showSuccess, showError } = useFirnToast()

/* Not optimistic: it is behind an explicit Save button, and the form keeps the edits if it fails. */
export const updateLandingPage = defineMutation(() => {
  const { mutateAsync, ...mutation } = useMutation({
    mutation: (input: UpdateLandingPageInput) => {
      const { $trpc } = useNuxtApp()
      return $trpc.dashboard.updateLandingPage.mutate(input)
    },
    onSuccess(response) {
      const queryCache = useQueryCache()
      queryCache.cancelQueries({ key: DASHBOARD_QUERY_KEYS.landingPage(), exact: true })
      queryCache.setQueryData(DASHBOARD_QUERY_KEYS.landingPage(), response)
      showSuccess('Your landing page has been updated.', 'Saved')
    },
    onError(error: Error) {
      showError(error.message, 'Landing page could not be saved')
    }
  })
  return { saveLandingPage: mutateAsync, ...mutation }
})
