/*
 * Integration test for the parents offered when registering new items (criteria first):
 * item type, temperature and free capacity filter, classification only ranks.
 * Runs against the isolated test CouchDB (see tests/setup/integration.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { EquipmentService } from '../../server/crud/inventory/equipment.server'
import { ContainerService } from '../../server/crud/inventory/containers.server'
import { ItemService } from '../../server/crud/inventory/items.server'
import type { Container, StorageEquipment } from '../../types/inventory'
import type { FirnUser } from '../../types/auth'
import { cleanupFixture, setupBaseFixture } from './fixtures'

const createdIds: string[] = []
let user: FirnUser
let deepFreezer: StorageEquipment
let fridge: StorageEquipment
let roomy: Container
let tight: Container
let platesOnly: Container
let reagentBox: Container
let expected: Container

beforeAll(async () => {
  const base = await setupBaseFixture()
  user = base.user
  createdIds.push(...base.createdIds)

  const equipment = (name: string, temperatureCategory: 'deep_freezer' | 'fridge') =>
    EquipmentService.createEquipment({
      parentSlug: base.room.slug,
      equipmentType: 'Freezer',
      name,
      capacity: [{ type: 'Compartment', capacity: 10 }],
      itemCapacity: [{ category: 'cryovial', capacity: 200 }],
      temperatureCategory
    })
  deepFreezer = await equipment('PLACETEST Deep Freezer', 'deep_freezer')
  fridge = await equipment('PLACETEST Fridge', 'fridge')
  createdIds.push(deepFreezer._id, fridge._id)

  const container = async (name: string, classification: 'Sample' | 'Reagent', type: 'cryovial' | 'plate', capacity: number) => {
    const created = await ContainerService.createContainer({
      containerType: 'Compartment', classification, name,
      parentSlug: deepFreezer.slug, parentKind: 'equipment',
      temperatureCategory: 'deep_freezer',
      capacity: [{ layout: 'count', childKind: 'item', type, capacity }]
    }, user)
    createdIds.push(created._id)
    return created
  }
  roomy = await container('PLACETEST Roomy', 'Sample', 'cryovial', 5)
  tight = await container('PLACETEST Tight', 'Sample', 'cryovial', 2)
  platesOnly = await container('PLACETEST Plates', 'Sample', 'plate', 5)
  reagentBox = await container('PLACETEST Reagents', 'Reagent', 'cryovial', 5)

  expected = await ContainerService.registerExpectedContainer({
    containerType: 'Compartment', classification: 'Sample', name: 'PLACETEST Expected',
    temperatureCategory: 'deep_freezer',
    capacity: [{ layout: 'count', childKind: 'item', type: 'cryovial', capacity: 5 }]
  } as Parameters<typeof ContainerService.registerExpectedContainer>[0], user)
  createdIds.push(expected._id)
})

afterAll(async () => {
  await cleanupFixture(createdIds)
})

const slugs = (targets: { slug: string }[]) => targets.map(target => target.slug)

describe('getItemPlacementTargets', () => {
  it('offers parents at the temperature that accept the type and have room for the count', async () => {
    const targets = await ItemService.getItemPlacementTargets({
      category: 'cryovial', count: 3, temperatureCategory: 'deep_freezer'
    })
    const found = slugs(targets)
    expect(found).toContain(deepFreezer.slug)
    expect(found).toContain(roomy.slug)
    expect(found).toContain(reagentBox.slug)
    expect(found).not.toContain(fridge.slug) // wrong temperature
    expect(found).not.toContain(tight.slug) // 2 free, 3 needed
    expect(found).not.toContain(platesOnly.slug) // does not accept cryovials
  })

  it('reports the free capacity of a container', async () => {
    const targets = await ItemService.getItemPlacementTargets({ category: 'cryovial', count: 1, temperatureCategory: 'deep_freezer' })
    expect(targets.find(target => target.slug === roomy.slug)?.free).toBe(5)
    expect(targets.find(target => target.slug === tight.slug)?.free).toBe(2)
  })

  it('offers any temperature when the items have none', async () => {
    const found = slugs(await ItemService.getItemPlacementTargets({ category: 'cryovial', count: 1 }))
    expect(found).toContain(fridge.slug)
    expect(found).toContain(roomy.slug)
  })

  it('never offers a container that is not stored in our custody', async () => {
    const found = slugs(await ItemService.getItemPlacementTargets({ category: 'cryovial', count: 1 }))
    expect(found).not.toContain(expected.slug)
  })

  it('lists a container of the same classification first but does not exclude the others', async () => {
    const reagent = slugs(await ItemService.getItemPlacementTargets({
      category: 'cryovial', count: 1, temperatureCategory: 'deep_freezer', classification: 'Reagent'
    }))
    expect(reagent.indexOf(reagentBox.slug)).toBeLessThan(reagent.indexOf(roomy.slug))
    expect(reagent).toContain(roomy.slug)

    const sample = slugs(await ItemService.getItemPlacementTargets({
      category: 'cryovial', count: 1, temperatureCategory: 'deep_freezer', classification: 'Sample'
    }))
    expect(sample.indexOf(roomy.slug)).toBeLessThan(sample.indexOf(reagentBox.slug))
  })

  it('agrees with the move targets for items of the same kind', async () => {
    const item = await ItemService.createItem({
      category: 'cryovial', name: 'PLACETEST Mover', temperatureCategory: 'deep_freezer',
      parentSlug: tight.slug, parentKind: 'container'
    } as Parameters<typeof ItemService.createItem>[0], user)
    createdIds.push(item._id)
    const moves = await ItemService.getMoveTargetsForItems([item.slug])
    const placements = await ItemService.getItemPlacementTargets({ category: 'cryovial', count: 1, temperatureCategory: 'deep_freezer' })
    // A move excludes the item's current parent; placement has no such parent.
    expect(slugs(placements).filter(slug => slug !== tight.slug)).toEqual(slugs(moves))
  })
})
