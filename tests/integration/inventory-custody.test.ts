/*
 * Integration test for objects entering and leaving custody: expected objects are registered
 * unplaced and later placed, and consigned objects leave storage without being destroyed.
 *
 * Runs against a real CouchDB (isolated test database) because the interesting behaviour is in the
 * parent counters, the move-target view and the cascade over stored contents.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { EquipmentService } from '../../server/crud/inventory/equipment.server'
import { ContainerService } from '../../server/crud/inventory/containers.server'
import { ItemService } from '../../server/crud/inventory/items.server'
import { BarcodeScanService } from '../../server/crud/inventory/barcode-scan.server'
import { BARCODE_FOR_ACTION } from '../../schemas/inventory/barcode'
import { inventoryStatusSchema } from '../../schemas/inventory/metadata'
import { inventorySearchInputSchema } from '../../schemas/inventory/search'
import type { Container, InventoryItem, StorageEquipment } from '../../types/inventory'
import type { FirnUser } from '../../types/auth'
import { cleanupFixture, setupBaseFixture } from './fixtures'

const createdIds: string[] = []
let user: FirnUser
let freezer: StorageEquipment
let shelfBox: Container

const countCapacity = [{ layout: 'count' as const, childKind: 'item' as const, type: 'cryovial' as const, capacity: 20 }]

async function storedIn(containerSlug: string): Promise<number> {
  const entry = (await ContainerService.getContainerBySlug(containerSlug))!.capacity![0]!
  return entry.stored
}

async function makeBox(name: string): Promise<Container> {
  const box = await ContainerService.createContainer({
    containerType: 'Compartment', classification: 'Sample', name,
    parentSlug: freezer.slug, parentKind: 'equipment', capacity: countCapacity
  }, user)
  createdIds.push(box._id)
  return box
}

async function makeVial(name: string, box: Container): Promise<InventoryItem> {
  const vial = await ItemService.createItem({ category: 'cryovial', name, parentSlug: box.slug, parentKind: 'container' }, user)
  createdIds.push(vial._id)
  return vial
}

async function expectVial(name: string): Promise<InventoryItem> {
  const vial = await ItemService.registerExpectedItem({ category: 'cryovial', name }, user)
  createdIds.push(vial._id)
  return vial
}

async function expectBox(name: string): Promise<Container> {
  const box = await ContainerService.registerExpectedContainer({
    containerType: 'Compartment', classification: 'Sample', name, capacity: countCapacity
  }, user)
  createdIds.push(box._id)
  return box
}

beforeAll(async () => {
  const base = await setupBaseFixture()
  user = base.user
  createdIds.push(...base.createdIds)
  freezer = await EquipmentService.createEquipment({
    parentSlug: base.room.slug,
    equipmentType: 'Freezer',
    name: 'CUSTODY Freezer',
    capacity: [{ type: 'Compartment', capacity: 8 }],
    itemCapacity: [{ category: 'cryovial', capacity: 50 }],
    temperatureCategory: 'deep_freezer'
  })
  createdIds.push(freezer._id)
  shelfBox = await makeBox('CUSTODY Shelf Box')
})

afterAll(async () => {
  await cleanupFixture(createdIds)
})

describe('Expected objects', () => {
  it('are registered without a parent and take up no storage', async () => {
    const vial = await expectVial('CUSTODY Ordered Vial')
    expect(vial.status).toBe('awaiting_placement')
    expect(vial.parent).toBeNull()
    expect(vial.barcode).toBeTruthy()
    expect(await storedIn(shelfBox.slug)).toBe(0)
  })

  it('cannot be moved or located, only placed', async () => {
    const vial = await expectVial('CUSTODY Unmovable Vial')
    const destination = { itemSlug: [vial.slug], newParentSlug: shelfBox.slug, newParentKind: 'container' as const }
    await expect(ItemService.moveItem(destination, user)).rejects.toThrow('cannot be moved')
    await expect(ItemService.locateItem(destination, user)).rejects.toThrow('not allowed')

    const [placed] = await ItemService.placeItem(destination, user)
    expect(placed!.status).toBe('available')
    expect(placed!.actionLog.at(-1)!.actionType).toBe('place')
    expect(await storedIn(shelfBox.slug)).toBe(1)
  })

  it('can record their arrival date when placed, but not when located', async () => {
    const vial = await expectVial('CUSTODY Arriving Vial')
    const destination = { itemSlug: [vial.slug], newParentSlug: shelfBox.slug, newParentKind: 'container' as const }
    await expect(ItemService.locateItem({ ...destination, arrivalDate: '2026-12-07' }, user))
      .rejects.toThrow('only be set when placing')

    const [placed] = await ItemService.placeItem({ ...destination, arrivalDate: '2026-12-07' }, user)
    expect(placed!.arrivalDate).toBe('2026-12-07')
    expect(placed!.actionLog.at(-1)!.changes).toContainEqual({ field: 'arrivalDate', before: null, after: '2026-12-07' })
  })

  it('cannot take content until placed, and are no move target', async () => {
    const box = await expectBox('CUSTODY Ordered Box')
    await expect(makeVial('CUSTODY Early Vial', box)).rejects.toThrow('cannot take any content')

    const vial = await makeVial('CUSTODY Waiting Vial', shelfBox)
    const targets = await ItemService.getMoveTargetsForItem(vial.slug)
    expect(targets.map(target => target.slug)).not.toContain(box.slug)

    const [placed] = await ContainerService.placeContainer(
      { containerSlug: [box.slug], newParentSlug: freezer.slug, newParentKind: 'equipment' }, user)
    expect(placed!.status).toBe('available')
    const after = await ItemService.getMoveTargetsForItem(vial.slug)
    expect(after.map(target => target.slug)).toContain(box.slug)
  })
})

describe('Consignment', () => {
  it('requires a recipient note', async () => {
    const vial = await makeVial('CUSTODY Nameless Vial', shelfBox)
    await expect(ItemService.alterItem({ itemSlug: [vial.slug], performedAction: 'consign' }, user))
      .rejects.toThrow('recipient')
  })

  it('frees the slot and leaves a terminal status', async () => {
    const box = await makeBox('CUSTODY Source Box')
    const vial = await makeVial('CUSTODY Leaving Vial', box)
    const [sent] = await ItemService.alterItem(
      { itemSlug: [vial.slug], performedAction: 'consign', logComment: 'To A. Doe' }, user)
    expect(sent!.status).toBe('consigned')
    expect(sent!.parent).toBeNull()
    expect(await storedIn(box.slug)).toBe(0)
    await expect(ItemService.alterItem({ itemSlug: [vial.slug], performedAction: 'checkout' }, user))
      .rejects.toThrow('not allowed')
  })

  it('takes the contents of a container along, keeping them in it', async () => {
    const box = await makeBox('CUSTODY Customer Box')
    const vial = await makeVial('CUSTODY Customer Vial', box)
    await ContainerService.alterContainer(
      { containerSlug: [box.slug], performedAction: 'consign', logComment: 'To A. Doe' }, user)

    const sentBox = (await ContainerService.getContainerBySlug(box.slug))!
    const sentVial = (await ItemService.getItemBySlug(vial.slug))!
    expect(sentBox.status).toBe('consigned')
    expect(sentBox.parent).toBeNull()
    expect(sentVial.status).toBe('consigned')
    expect(sentVial.parent?.id).toBe(box._id)
    expect(sentVial.actionLog.at(-1)!.notes).toContain('To A. Doe')
    expect(await storedIn(box.slug)).toBe(1)
  })

  it('is refused as a whole when one content may not leave', async () => {
    const box = await makeBox('CUSTODY Blocked Box')
    const free = await makeVial('CUSTODY Free Vial', box)
    const reserved = await makeVial('CUSTODY Reserved Vial', box)
    await ItemService.alterItem({ itemSlug: [reserved.slug], performedAction: 'reserve' }, user)

    await expect(ContainerService.alterContainer(
      { containerSlug: [box.slug], performedAction: 'consign', logComment: 'To A. Doe' }, user
    )).rejects.toThrow(reserved.slug)
    expect((await ContainerService.getContainerBySlug(box.slug))!.status).toBe('available')
    expect((await ItemService.getItemBySlug(free.slug))!.status).toBe('available')
  })
})

describe('Contents and destinations', () => {
  it('refuses to consign a container while one of its items is checked out', async () => {
    const box = await makeBox('CUSTODY Bench Box')
    const out = await makeVial('CUSTODY Bench Vial', box)
    await ItemService.alterItem({ itemSlug: [out.slug], performedAction: 'checkout' }, user)

    await expect(ContainerService.alterContainer(
      { containerSlug: [box.slug], performedAction: 'consign', logComment: 'To A. Doe' }, user
    )).rejects.toThrow(out.slug)
    expect((await ItemService.getItemBySlug(out.slug))!.status).toBe('in_use')
  })

  it('refuses to put anything into a lost container', async () => {
    const box = await makeBox('CUSTODY Missing Box')
    const vial = await makeVial('CUSTODY Homeless Vial', shelfBox)
    await ContainerService.alterContainer({ containerSlug: [box.slug], performedAction: 'post_missing' }, user)

    await expect(ItemService.moveItem(
      { itemSlug: [vial.slug], newParentSlug: box.slug, newParentKind: 'container' }, user
    )).rejects.toThrow('cannot take any content')
  })

  it('disposes of a lost item directly without touching the former parent', async () => {
    const box = await makeBox('CUSTODY Lost Dispose Box')
    const vial = await makeVial('CUSTODY Lost Dispose Vial', box)
    await ItemService.alterItem({ itemSlug: [vial.slug], performedAction: 'post_missing' }, user)
    const storedAfterLoss = await storedIn(box.slug)

    await ItemService.alterItem({ itemSlug: [vial.slug], performedAction: 'dispose' }, user)
    const disposed = (await ItemService.getItemBySlug(vial.slug))!
    expect(disposed.status).toBe('disposed')
    expect(disposed.parent).toBeNull()
    expect(disposed.actionLog.map(e => e.actionType).slice(-2)).toEqual(['post_missing', 'dispose'])
    expect(await storedIn(box.slug)).toBe(storedAfterLoss)

    await expect(ItemService.alterItem(
      { itemSlug: [vial.slug], performedAction: 'consign', logComment: 'To A. Doe' }, user
    )).rejects.toThrow('not allowed')
  })

  it('disposes of a lost container directly and still refuses to consign it', async () => {
    const box = await makeBox('CUSTODY Lost Dispose Container')
    await ContainerService.alterContainer({ containerSlug: [box.slug], performedAction: 'post_missing' }, user)

    await expect(ContainerService.alterContainer(
      { containerSlug: [box.slug], performedAction: 'consign', logComment: 'To A. Doe' }, user
    )).rejects.toThrow('not allowed')
    await ContainerService.alterContainer({ containerSlug: [box.slug], performedAction: 'dispose' }, user)
    const disposed = (await ContainerService.getContainerBySlug(box.slug))!
    expect(disposed.status).toBe('disposed')
    expect(disposed.parent).toBeNull()
  })
})

describe('Receiving and consigning by scan', () => {
  it('places expected objects when a destination follows them, without a card', async () => {
    const vial = await expectVial('CUSTODY Scanned Vial')
    const codes = [vial.barcode!, shelfBox.barcode!]
    const plan = await BarcodeScanService.resolveScan(codes, user)
    expect(plan.action).toBe('place')
    expect(plan.explicitAction).toBe(false)

    await BarcodeScanService.applyScan(codes, user)
    const placed = (await ItemService.getItemBySlug(vial.slug))!
    expect(placed.status).toBe('available')
    expect(placed.parent?.id).toBe(shelfBox._id)
  })

  it('asks for the destination when an expected object is scanned alone', async () => {
    const vial = await expectVial('CUSTODY Lonely Vial')
    const plan = await BarcodeScanService.resolveScan([vial.barcode!], user)
    expect(plan.targets[0]!.executable).toBe(false)
    expect(plan.targets[0]!.reason).toContain('awaiting placement')
  })

  it('applies a consign card only with a note', async () => {
    const vial = await makeVial('CUSTODY Card Vial', shelfBox)
    const codes = [vial.barcode!, BARCODE_FOR_ACTION.consign]

    const refused = await BarcodeScanService.applyScan(codes, user)
    expect(refused.plan.commentRequired).toBe(true)
    expect(refused.plan.error).toContain('recipient')
    expect(refused.applied).toEqual([])

    await BarcodeScanService.applyScan(codes, user, 'To A. Doe')
    expect((await ItemService.getItemBySlug(vial.slug))!.status).toBe('consigned')
  })
})

describe('Search input', () => {
  it('accepts every status at once', () => {
    const parsed = inventorySearchInputSchema.safeParse({ query: 'box', statuses: inventoryStatusSchema.options })
    expect(parsed.success).toBe(true)
  })
})
