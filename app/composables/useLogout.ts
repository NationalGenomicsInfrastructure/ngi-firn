/*
 * Logging out on purpose. Lab computers are shared, so nothing of the previous user may stay in
 * memory: the page is loaded afresh, which drops the Pinia Colada caches and all other client state.
 */
export function useLogout() {
  const { clear } = useUserSession()

  async function logout(redirectTo = '/') {
    await clear()
    await navigateTo(redirectTo, { external: true })
  }

  return { logout }
}
