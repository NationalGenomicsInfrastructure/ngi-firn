/**
 * GitHub OAuth handler with optional redirect URL support.
 *
 * To redirect users back to a specific page after login/linking, append the
 * redirectUrl query parameter when initiating the flow:
 *
 *   /api/auth/github?redirectUrl=/settings/tokens
 *
 * Only paths on this site are accepted to prevent open redirects (see toLocalRedirect).
 */
import type { H3Event } from 'h3'
import { getCookie, getQuery, deleteCookie, setCookie } from 'h3'
import { UserService } from '../../crud/users.server'
import { toLocalRedirect } from '../../security/redirects.server'
import type { GitHubUser, SessionUser, SessionUserSecure } from '../../../types/auth'

const OAUTH_REDIRECT_COOKIE = 'oauth-github-redirect'
const OAUTH_COOKIE_MAX_AGE = 60 * 10 // 10 minutes, aligned with OAuth state
// How long after signing up GitHub can be linked. Later, someone else may be at the computer.
const REGISTRATION_MAX_AGE_MS = 10 * 60 * 1000

/**
 * Get and clear the redirect URL stored when initiating the OAuth flow.
 * Only returns paths on this site to prevent open redirects.
 */
function getAndClearRedirectUrl(event: H3Event): string | null {
  const redirectUrl = getCookie(event, OAUTH_REDIRECT_COOKIE)
  deleteCookie(event, OAUTH_REDIRECT_COOKIE, { path: '/' })
  return toLocalRedirect(redirectUrl)
}

const githubHandler = defineOAuthGitHubEventHandler({
  async onSuccess(event, { user }) {
    /* user object example:
    * login: '[[:letters:]]+',
    * id: '[[:digits:]]+',
    * node_id: '[[:alnum:]]+',
    * avatar_url: 'URL',
    * gravatar_id: '',
    * url: 'https://api.github.com/users/[[:letters:]]+',
    * html_url: 'https://github.com/[[:letters:]]+',
    * followers_url: 'https://api.github.com/users/[[:letters:]]+/followers',
    * following_url: 'https://api.github.com/users/[[:letters:]]+/following{/other_user}',
    * gists_url: 'https://api.github.com/users/[[:letters:]]+/gists{/gist_id}',
    * starred_url: 'https://api.github.com/users/[[:letters:]]+/starred{/owner}{/repo}',
    * subscriptions_url: 'https://api.github.com/users/[[:letters:]]+/subscriptions',
    * organizations_url: 'https://api.github.com/users/[[:letters:]]+/orgs',
    * repos_url: 'https://api.github.com/users/[[:letters:]]+/repos',
    * events_url: 'https://api.github.com/users/[[:letters:]]+/events{/privacy}',
    * received_events_url: 'https://api.github.com/users/[[:letters:]]+/received_events',
    * type: 'User',
    * user_view_type: 'public',
    * site_admin: Boolean,
    * name: '[[:letters:]]+',
    * company: '[[:letters:]]+',
    * blog: 'URL',
    * location: '[[:letters:]]+',
    * email: null,
    * hireable: null,
    * bio: '[[:letters:]]+',
    * twitter_username: null,
    * notification_email: null,
    * public_repos: '[[:digits:]]+',
    * public_gists: '[[:digits:]]+',
    * followers: '[[:digits:]]+',
    * following: '[[:digits:]]+',
    * created_at: 'YYYY-MM-DDTHH:MM:SSZ',
    * updated_at: 'YYYY-MM-DDTHH:MM:SSZ'
    */

    const githubUser: GitHubUser = {
      provider: 'github',
      githubId: Number(user.id),
      githubNodeId: user.node_id,
      githubName: user.name,
      githubAvatar: user.avatar_url,
      githubEmail: user.email || null,
      githubUrl: user.html_url
    }

    /*
     * Since Google is our source of truth, GitHub users must exist in the database or are rejected.
     * There is one exception: If we can match the GitHub user to a Google user, we will link the two.
     * 1. User is already in the database and is approved -> log in and redirect to main app
     * 2. User is already in the database but not approved -> redirect to pending page
     * 3. GitHub user can be matched to User from Google -> link the two.
     * 4. GitHub user cannot be matched to existing user -> reject.
     */

    try {
      // Search for existing user in database
      // This will only work, if the accounts have already been linked previously, since the match is based on otherwise unknown GitHub ID.
      // (Matching based on the e-mail address is too flaky, since it is often null)
      const firnUser = await UserService.matchGitHubUser(githubUser)

      if (firnUser) {
        if (!firnUser.allowLogin || firnUser.isRetired) {
          // User is not approved or retired, redirect to pending page (case 2)
          await replaceUserSession(event, {
            // Any extra fields for the session data
            authStatus: {
              kind: 'warning',
              reject: true,
              title: 'Account is awaiting approval',
              message: 'Your account is not approved yet for access to Firn. Please contact the admin to get access.'
            }
          })
          const redirectUrl = getAndClearRedirectUrl(event) ?? '/?step=pending-approval'
          return sendRedirect(event, redirectUrl, 401)
        }
        else {
        // User is approved, set session and redirect to main app (case 1)

          const [sessionUser, sessionUserSecure] = await UserService.convertToSessionUser(firnUser, 'github')

          await replaceUserSession(event, {
            user: sessionUser,
            secure: sessionUserSecure,
            authStatus: {
              kind: 'success',
              reject: false,
              title: 'Welcome to Firn!',
              message: `Successfully signed in as ${sessionUser.name}.`
            }

          })

          const redirectUrl = getAndClearRedirectUrl(event) ?? '/firn'
          return sendRedirect(event, redirectUrl, 201)
        }
      }
      else { // no FirnUser found in the database based on the GitHub ID -> this is likely a linking attempt
      // A linking attempt comes from a logged-in user, or from someone who has just registered and is not approved yet.
        const session = await getUserSession(event) // get the server session
        const sessionUser = session?.user as SessionUser | undefined
        const startedAt = session?.registration?.startedAt
        const isRegistering = startedAt !== undefined && Date.now() - startedAt < REGISTRATION_MAX_AGE_MS

        if (sessionUser || isRegistering) {
          if (sessionUser?.linkedGitHub) {
            // The sessionUser is already linked to a GitHub user, but it was not matched to the current OAuth GitHub user -> reject
            await replaceUserSession(event, {
              authStatus: {
                kind: 'error',
                reject: true,
                title: 'Account already linked',
                message: 'Your account is already linked to a different GitHub account. Please contact an admin to delete the existing link.'
              }
            })
            const redirectUrl = getAndClearRedirectUrl(event) ?? '/'
            return sendRedirect(event, redirectUrl, 401)
          }
          else {
            // The sessionUser is not linked to a GitHub user, so we can link it to the current OAuth GitHub user

            // get the Document ID of the FirnUser in the database. This information is stored in the secure parts of the session on the server and unavailable to the client.
            const sessionUserSecure = session?.secure as SessionUserSecure

            // get the FirnUser from the database based on the Document ID
            const referenceUser = await UserService.matchSessionUserSecure(sessionUserSecure)

            if (referenceUser) {
              // link the FirnUser to the OAuth GitHub user
              const linkedUser = await UserService.linkGitHubUser(referenceUser, githubUser)

              if (linkedUser && (!linkedUser.allowLogin || linkedUser.isRetired)) {
                // Linked, but the account is not approved: this must not log them in.
                await replaceUserSession(event, {
                  authStatus: {
                    kind: 'warning',
                    reject: true,
                    title: 'GitHub account linked, awaiting approval',
                    message: 'Your GitHub account is linked. You can log in once an admin has approved your account.'
                  }
                })
                getAndClearRedirectUrl(event)
                return sendRedirect(event, '/?step=pending-approval', 401)
              }
              else if (linkedUser) {
                // update the sessionUser with the linked GitHub user
                // convert to session user
                const [sessionUser, sessionUserSecure] = await UserService.convertToSessionUser(linkedUser, 'github')

                // update the sessionUser with the linked GitHub user
                await replaceUserSession(event, {
                  user: sessionUser,
                  secure: sessionUserSecure,
                  authStatus: {
                    kind: 'success',
                    reject: true,
                    title: 'GitHub login method successfully linked',
                    message: `Successfully linked your Firn user account ${sessionUser.name} to your GitHub account.`
                  }
                })
                const redirectUrl = getAndClearRedirectUrl(event) ?? '/firn'
                return sendRedirect(event, redirectUrl, 201)
              }
              else { // the linking failed, likely a database issue with updating the document then.
                // error linking the FirnUser to the OAuth GitHub user
                await replaceUserSession(event, {
                  authStatus: {
                    kind: 'error',
                    reject: true,
                    title: 'Error linking GitHub account',
                    message: 'An error occurred while linking your GitHub account. Please try again.'
                  }
                })
                const redirectUrl = getAndClearRedirectUrl(event) ?? '/'
                return sendRedirect(event, redirectUrl, 401)
              }
            }
            else { // no reference user found. There is no document in the database with the same Document ID as the sessionUserSecure.
              // error matching the FirnUser to the OAuth GitHub user
              await replaceUserSession(event, {
                authStatus: {
                  kind: 'error',
                  reject: true,
                  title: 'Error identifying your Firn user account.',
                  message: 'An error occurred while loading your Firn user account. Please log in with your Google account instead.'
                }
              })
              const redirectUrl = getAndClearRedirectUrl(event) ?? '/'
              return sendRedirect(event, redirectUrl, 401)
            }
          }
        }
        else {
          // no sessionUser found, this is a new user
          await replaceUserSession(event, {
            authStatus: {
              kind: 'error',
              reject: true,
              title: 'Error identifying your Firn user account.',
              message: 'An error occurred while loading your Firn user account. Please log in with your Google account instead.'
            }
          })
          const redirectUrl = getAndClearRedirectUrl(event) ?? '/'
          return sendRedirect(event, redirectUrl, 401)
        }
      } // closes the FirnUser check
    }
    catch (error) {
      console.error('Error in GitHub OAuth handler of user', user.name, user.email, error)
      await replaceUserSession(event, {
        // Any extra fields for the session data
        authStatus: {
          kind: 'error',
          reject: true,
          title: 'Technical error with the GitHub login',
          message: 'An error occurred while signing in with GitHub. Please try again or contact the admin.'
        }
      })
      const redirectUrl = getAndClearRedirectUrl(event) ?? '/'
      return sendRedirect(event, redirectUrl, 400)
    }
  },

  async onError(event, error) {
    console.error('Error in GitHub OAuth handler:', {
      message: error?.message,
      stack: error?.stack,
      name: error?.name,
      cause: error?.cause
    })

    if (error?.message?.includes('state mismatch')) {
      console.error('OAuth State Mismatch Debug Info:')
      console.error('- Request URL:', event.node.req.url)
      console.error('- Request method:', event.node.req.method)
      console.error('- User agent:', event.node.req.headers['user-agent'])
      console.error('- Referer:', event.node.req.headers.referer)
      console.error('- Query parameters:', getQuery(event))
      console.error('- Request headers:', {
        // Presence only: the cookie header carries the session, which must never reach the logs.
        'has-cookie': Boolean(event.node.req.headers.cookie),
        'x-forwarded-for': event.node.req.headers['x-forwarded-for'],
        'x-real-ip': event.node.req.headers['x-real-ip']
      })
    }

    await clearUserSession(event)
    await setUserSession(event, {
      authStatus: {
        kind: 'error',
        reject: true,
        title: 'Technical error with the GitHub login',
        message: 'An error occurred while signing in with GitHub. Please try again or contact the admin.'
      }
    })
    const redirectUrl = getAndClearRedirectUrl(event) ?? '/'
    return sendRedirect(event, redirectUrl, 400)
  }
})

export default defineEventHandler(async (event: H3Event) => {
  const query = getQuery<{ redirectUrl?: string, code?: string }>(event)
  if (query.redirectUrl && !query.code) {
    const redirectUrl = toLocalRedirect(query.redirectUrl)
    if (redirectUrl) {
      setCookie(event, OAUTH_REDIRECT_COOKIE, redirectUrl, {
        httpOnly: true,
        secure: process.env.NODE_ENV !== 'development',
        sameSite: 'lax',
        maxAge: OAUTH_COOKIE_MAX_AGE,
        path: '/'
      })
    }
  }
  return githubHandler(event)
})
