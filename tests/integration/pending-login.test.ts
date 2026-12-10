/*
 * An account that is not approved must never be logged in. Drives the real Google and GitHub OAuth
 * handlers, with the Nuxt session helpers replaced by an in-memory session, against the isolated
 * test CouchDB.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { ensureDatabase, ensureViews } from '../../server/crud/views'
import { UserService } from '../../server/crud/users.server'
import { createCallerFactory } from '../../server/trpc/init'
import { usersRouter } from '../../server/trpc/routers/users'
import type { Context } from '../../types/trpc'
import type { SessionUserSecure } from '../../types/auth'
import { cleanupFixture } from './fixtures'

interface Session {
  user?: { name: string }
  secure?: SessionUserSecure
  registration?: { name: string, startedAt: number }
}

type OAuthLogin = (profile: Record<string, unknown>) => Promise<string>

const createdIds: string[] = []
let session: Session = {}
let googleLogin: OAuthLogin
let githubLogin: OAuthLogin

const suffix = Math.floor(Math.random() * 1e9)
const googleProfile = {
  sub: String(suffix),
  hd: 'scilifelab.se',
  name: 'Pat Pending',
  given_name: 'Pat',
  family_name: 'Pending',
  picture: '',
  email: `bctest-pending-${suffix}@scilifelab.se`,
  email_verified: true
}
const githubProfile = { id: suffix, node_id: 'node', name: 'Pat', avatar_url: '', email: null, html_url: 'https://github.com/example' }

function fakeEvent() {
  return {
    path: '/api/auth/oauth',
    context: {},
    node: {
      req: { url: '/api/auth/oauth', method: 'GET', headers: {} },
      res: { getHeader: () => undefined, setHeader: () => {}, removeHeader: () => {}, appendHeader: () => {} }
    }
  }
}

beforeAll(async () => {
  await ensureDatabase()
  await ensureViews()

  let profile: Record<string, unknown> = {}
  const oauthHandler = (config: { onSuccess: (event: unknown, data: { user: unknown }) => unknown }) =>
    (event: unknown) => config.onSuccess(event, { user: profile })
  vi.stubGlobal('defineOAuthGoogleEventHandler', oauthHandler)
  vi.stubGlobal('defineOAuthGitHubEventHandler', oauthHandler)
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getUserSession', async () => session)
  vi.stubGlobal('replaceUserSession', async (_event: unknown, next: Session) => {
    session = next
  })
  vi.stubGlobal('sendRedirect', (_event: unknown, location: string) => location)

  const google = (await import('../../server/api/auth/google.get')).default as unknown as (event: unknown) => Promise<string>
  const github = (await import('../../server/api/auth/github.get')).default as unknown as (event: unknown) => Promise<string>
  googleLogin = (next) => {
    profile = next
    return google(fakeEvent())
  }
  githubLogin = (next) => {
    profile = next
    return github(fakeEvent())
  }
})

afterAll(async () => {
  vi.unstubAllGlobals()
  await cleanupFixture(createdIds)
})

describe('an account awaiting approval', () => {
  it('is not logged in by signing up', async () => {
    expect(await googleLogin(googleProfile)).toBe('/?step=link-github')
    createdIds.push(session.secure!.id)
    expect(session.user).toBeUndefined()
    expect(session.registration?.name).toBeTruthy()

    const api = createCallerFactory(usersRouter)({ secure: session.secure } as Context)
    await expect(api.getUserInfoSelf()).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it('cannot link GitHub from a registration left open on the computer', async () => {
    const registered = session
    session = { ...registered, registration: { ...registered.registration!, startedAt: Date.now() - 11 * 60 * 1000 } }
    expect(await githubLogin(githubProfile)).toBe('/')
    expect(session.user).toBeUndefined()
    const user = await UserService.matchSessionUserSecure(registered.secure!)
    expect(user?.githubId).toBeNull()
    session = registered
  })

  it('can link GitHub while registering, without being logged in', async () => {
    const id = session.secure!.id
    expect(await githubLogin(githubProfile)).toBe('/?step=pending-approval')
    expect(session.user).toBeUndefined()
    expect(session.secure).toBeUndefined()
    const user = await UserService.matchSessionUserSecure({ id, allowLogin: false, isRetired: false, isAdmin: false, permissions: [] })
    expect(user?.githubId).toBe(githubProfile.id)
  })

  it.each([
    ['Google', () => googleLogin(googleProfile)],
    ['GitHub', () => githubLogin(githubProfile)]
  ])('is refused when signing in with %s again', async (_provider, login) => {
    session = {}
    expect(await login()).toBe('/?step=pending-approval')
    expect(session.user).toBeUndefined()
    expect(session.secure).toBeUndefined()
  })

  it('is logged in once approved', async () => {
    await UserService.setUserAccessByAdmin({
      googleId: suffix,
      googleGivenName: 'Pat',
      googleFamilyName: 'Pending',
      allowLogin: true,
      isRetired: false,
      isAdmin: false
    })
    session = {}
    expect(await githubLogin(githubProfile)).toBe('/firn')
    expect(session.user).toBeDefined()
  })
})
