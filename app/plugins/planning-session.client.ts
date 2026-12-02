import { useStoredPlanningSession } from '~/composables/usePlanningSession'

/*
 * Lab computers are shared, so a planning session must not outlive the login that started it.
 * Watching the login state covers every way of logging out, and a login found expired on page load.
 */
export default defineNuxtPlugin(() => {
  const { ready, loggedIn } = useUserSession()
  const session = useStoredPlanningSession()

  // Not logged in only counts once the login state has loaded, or a reload could end planning.
  watch([ready, loggedIn], ([isReady, isLoggedIn]) => {
    if (isReady && !isLoggedIn) session.value = null
  }, { immediate: true })
})
