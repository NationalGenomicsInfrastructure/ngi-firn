/*
 * Integration test for the items suggested for being marked expired: past their expiry date, or
 * linked only to projects that have been closed long enough. Runs against the isolated test
 * CouchDB (see tests/setup/integration.ts). The projects database is not available there, so the
 * items' project links are injected and ProjectService.getCloseDates is stubbed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { DateTime } from 'luxon'

import { EquipmentService } from '../../server/crud/inventory/equipment.server'
import { ItemService } from '../../server/crud/inventory/items.server'
import { ProjectService } from '../../server/crud/projects.server'
import type { DocumentReference } from '../../types/references'
import type { InventoryItem } from '../../types/inventory'
import type { FirnUser } from '../../types/auth'
import { cleanupFixture, setupBaseFixture } from './fixtures'

const createdIds: string[] = []
const day = (offset: number) => DateTime.now().plus({ days: offset }).toFormat('yyyy-MM-dd')
const link = (projectId: string): DocumentReference => ({ db: 'projects', id: `doc-${projectId}`, slug: projectId, name: projectId })

let user: FirnUser
const items: Record<string, InventoryItem> = {}
const projectsOf: Record<string, string[]> = {}
const closeDates = new Map<string, string>([
  ['P_OLD', day(-400)],
  ['P_OLD2', day(-800)],
  ['P_RECENT', day(-30)]
])

beforeAll(async () => {
  const base = await setupBaseFixture()
  createdIds.push(...base.createdIds)
  user = base.user
  const freezer = await EquipmentService.createEquipment({
    parentSlug: base.room.slug,
    equipmentType: 'Freezer',
    name: 'EXPTEST Freezer',
    capacity: [{ type: 'Compartment', capacity: 10 }],
    itemCapacity: [{ category: 'cryovial', capacity: 200 }],
    temperatureCategory: 'deep_freezer'
  })
  createdIds.push(freezer._id)

  const make = async (key: string, extra: { expiryDate?: string, projects?: string[] }) => {
    const item = await ItemService.createItem({
      category: 'cryovial', name: `EXPTEST ${key}`, expiryDate: extra.expiryDate,
      parentSlug: freezer.slug, parentKind: 'equipment'
    } as Parameters<typeof ItemService.createItem>[0], base.user)
    createdIds.push(item._id)
    items[key] = item
    projectsOf[item.slug] = extra.projects ?? []
  }

  await make('past', { expiryDate: day(-1) })
  await make('today', { expiryDate: day(0) })
  await make('future', { expiryDate: day(30) })
  await make('closedOnly', { projects: ['P_OLD'] })
  await make('closedTwo', { projects: ['P_OLD', 'P_OLD2'] })
  await make('mixedOpen', { projects: ['P_OLD', 'P_OPEN'] })
  await make('recent', { projects: ['P_RECENT'] })
  await make('noProjects', {})
  await make('both', { expiryDate: day(-5), projects: ['P_OLD'] })
})

afterEach(() => vi.restoreAllMocks())
afterAll(async () => {
  await cleanupFixture(createdIds)
})

/* Real items from the test database, with the injected project links. */
function stubProjects() {
  const real = ItemService.getAllItems.bind(ItemService)
  vi.spyOn(ItemService, 'getAllItems').mockImplementation(async () =>
    (await real()).map(item => projectsOf[item.slug]?.length
      ? { ...item, projectRefs: Object.fromEntries(projectsOf[item.slug]!.map(id => [id, link(id)])) }
      : item))
  vi.spyOn(ProjectService, 'getCloseDates').mockImplementation(async ids =>
    new Map([...closeDates].filter(([id]) => ids.includes(id))))
}

const mine = (list: { item: { slug: string } }[]) =>
  list.map(entry => entry.item.slug).filter(slug => Object.values(items).some(item => item.slug === slug))
const slugOf = (...keys: string[]) => keys.map(key => items[key]!.slug)

describe('getExpiryCandidates', () => {
  it('lists items strictly past their expiry date, not today or later', async () => {
    stubProjects()
    const { pastExpiry } = await ItemService.getExpiryCandidates(365)
    const found = mine(pastExpiry)
    expect(found).toContain(items.past!.slug)
    expect(found).not.toContain(items.today!.slug)
    expect(found).not.toContain(items.future!.slug)
  })

  it('lists items whose projects are all closed long enough, with the latest close date', async () => {
    stubProjects()
    const { projectsClosed } = await ItemService.getExpiryCandidates(365)
    expect(mine(projectsClosed).sort()).toEqual(slugOf('closedOnly', 'closedTwo').sort())
    expect(projectsClosed.find(entry => entry.item.slug === items.closedTwo!.slug)?.closedSince).toBe(day(-400))
  })

  it('excludes items with an open or too recently closed project, or with no project', async () => {
    stubProjects()
    const all = await ItemService.getExpiryCandidates(365)
    const found = [...mine(all.pastExpiry), ...mine(all.projectsClosed)]
    for (const key of ['mixedOpen', 'recent', 'noProjects']) expect(found).not.toContain(items[key]!.slug)
  })

  it('lists an item matching both rules once, under the expiry date, with both reasons', async () => {
    stubProjects()
    const { pastExpiry, projectsClosed } = await ItemService.getExpiryCandidates(365)
    expect(mine(projectsClosed)).not.toContain(items.both!.slug)
    expect(pastExpiry.find(entry => entry.item.slug === items.both!.slug)?.reasons)
      .toEqual(['past_expiry_date', 'projects_closed'])
  })

  it('follows the requested period', async () => {
    stubProjects()
    const { projectsClosed } = await ItemService.getExpiryCandidates(20)
    expect(mine(projectsClosed)).toContain(items.recent!.slug) // closed 30 days ago
    const longer = await ItemService.getExpiryCandidates(500)
    expect(mine(longer.projectsClosed)).toEqual([]) // the 400-day-old project is too recent for every item
  })

  it('never offers items that cannot be marked expired', async () => {
    stubProjects()
    await ItemService.alterItem({ itemSlug: [items.past!.slug], performedAction: 'mark_expired', logComment: 'test' }, user)
    const { pastExpiry } = await ItemService.getExpiryCandidates(365)
    expect(mine(pastExpiry)).not.toContain(items.past!.slug)
  })
})
