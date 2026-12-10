/*
 * Integration tests for the dashboard tRPC router: defaults, saving the landing page layout, and
 * who may see or save what. Runs against the isolated test CouchDB.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { couchDB } from '../../server/database/couchdb'
import { ensureDatabase, ensureViews } from '../../server/crud/views'
import { UserService } from '../../server/crud/users.server'
import { createCallerFactory } from '../../server/trpc/init'
import { dashboardRouter } from '../../server/trpc/routers/dashboard'
import type { Context } from '../../types/trpc'
import type { FirnUser } from '../../types/auth'
import { cleanupFixture } from './fixtures'

const createdIds: string[] = []
let user: FirnUser

const createCaller = createCallerFactory(dashboardRouter)

function callerFor(target: FirnUser, secure: { isAdmin?: boolean, allowLogin?: boolean, isRetired?: boolean } = {}) {
  const ctx: Context = {
    secure: { id: target._id, allowLogin: true, isRetired: false, isAdmin: false, permissions: [], ...secure }
  }
  return createCaller(ctx)
}

async function makeUser(label: string): Promise<FirnUser> {
  const suffix = Math.random().toString(36).slice(2, 10)
  const created = await UserService.createUserByAdmin({
    googleGivenName: label,
    googleFamilyName: 'DashboardTester',
    googleEmail: `bctest-dashboard-${label.toLowerCase()}-${suffix}@scilifelab.se`,
    isAdmin: false
  })
  if (!created) throw new Error(`Failed to create the ${label} user fixture.`)
  createdIds.push(created._id, `userconfig-${created._id}`)
  return created
}

function ids(page: { widgets: { id: string }[] }): string[] {
  return page.widgets.map(widget => widget.id)
}

beforeAll(async () => {
  await ensureDatabase()
  await ensureViews()
  user = await makeUser('Owner')
})

afterAll(async () => {
  await cleanupFixture(createdIds)
})

describe('dashboard router', () => {
  it('offers the defaults to a user who never saved anything', async () => {
    const page = await callerFor(user).getLandingPage()
    expect(page.widgets.filter(widget => widget.visible).map(widget => widget.id)).toEqual(['welcome', 'project-bookmarks'])
    expect(ids(page)).not.toContain('user-requests')
    expect(await couchDB.getDocument(`userconfig-${user._id}`)).toBeNull()
  })

  it('offers the admin widget to administrators only', async () => {
    const page = await callerFor(user, { isAdmin: true }).getLandingPage()
    expect(ids(page)).toContain('user-requests')
    await expect(callerFor(user).updateLandingPage({ widgets: [{ id: 'user-requests', visible: true }] }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('keeps the saved order and appends widgets missing from it', async () => {
    await callerFor(user).updateLandingPage({
      widgets: [{ id: 'unclaimed-tasks', visible: true }, { id: 'welcome', visible: false }]
    })
    const page = await callerFor(user).getLandingPage()
    expect(page.widgets.slice(0, 2).map(({ id, visible }) => ({ id, visible }))).toEqual([
      { id: 'unclaimed-tasks', visible: true },
      { id: 'welcome', visible: false }
    ])
    expect(ids(page)).toEqual(['unclaimed-tasks', 'welcome', 'project-bookmarks', 'work-in-progress'])
  })

  it('saves again over an existing document', async () => {
    await callerFor(user).updateLandingPage({ widgets: [{ id: 'welcome', visible: true }] })
    expect(ids(await callerFor(user).getLandingPage())[0]).toBe('welcome')
  })

  it('survives concurrent first saves', async () => {
    const other = await makeUser('Concurrent')
    const save = () => callerFor(other).updateLandingPage({ widgets: [{ id: 'welcome', visible: false }] })
    await Promise.all([save(), save()])
    expect((await callerFor(other).getLandingPage()).widgets[0]).toMatchObject({ id: 'welcome', visible: false })
  })

  it('ignores stored widgets that no longer exist', async () => {
    const config = await couchDB.getDocument<{ _id: string, _rev: string, landingPage: { widgets: unknown[] } }>(`userconfig-${user._id}`)
    config!.landingPage.widgets.unshift({ id: 'retired-widget', visible: true })
    await couchDB.updateDocument(config!._id, config!, config!._rev)
    expect(ids(await callerFor(user).getLandingPage())).not.toContain('retired-widget')
  })

  it('rejects a widget listed twice', async () => {
    await expect(callerFor(user).updateLandingPage({
      widgets: [{ id: 'welcome', visible: true }, { id: 'welcome', visible: false }]
    })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('refuses unapproved and retired accounts', async () => {
    await expect(callerFor(user, { allowLogin: false }).getLandingPage()).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    await expect(callerFor(user, { isRetired: true }).updateLandingPage({ widgets: [] })).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it('deletes the settings together with the user', async () => {
    const leaving = await makeUser('Leaving')
    await callerFor(leaving).updateLandingPage({ widgets: [] })
    await UserService.deleteUserByAdmin({
      googleId: leaving.googleId,
      googleGivenName: leaving.googleGivenName,
      googleFamilyName: leaving.googleFamilyName
    })
    expect(await couchDB.getDocument(`userconfig-${leaving._id}`)).toBeNull()
  })
})
