import { useActivationDrafts } from '~/composables/useActivationDrafts'
import { useStoredPlanningSession } from '~/composables/usePlanningSession'

/*
 * Lab computers and phones are shared, so neither a planning session nor unrecorded ticks may
 * outlive the login that made them. Watching the login state covers every way of logging out, and a
 * login found expired on page load.
 */
export default defineNuxtPlugin(() => {
  const { ready, loggedIn } = useUserSession()
  const planningSession = useStoredPlanningSession()
  const activationDrafts = useActivationDrafts()

  // Not logged in only counts once the login state has loaded, or a reload could lose both.
  watch([ready, loggedIn], ([isReady, isLoggedIn]) => {
    if (!isReady || isLoggedIn) return
    planningSession.value = null
    activationDrafts.clear()
  }, { immediate: true })
})
