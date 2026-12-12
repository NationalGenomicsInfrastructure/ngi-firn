export default defineNuxtRouteMiddleware(() => {
  const { session } = useUserSession()

  // Keeps non-admins off the admin pages. tRPC procedures are protected server-side on their own.
  // The redirect must be returned: inside middleware, navigateTo only describes the target.
  if (!session.value?.user?.isAdminClientside) {
    return navigateTo('/firn')
  }
})
