/*
 * Integration test for unsetting a temperature category or classification. On update `null` means "unset" and
 * `undefined` means "untouched"; an unset container/item fits under any parent, which is the way
 * out when its category clashes with the parent's.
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
let box: Container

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
      itemCapacity: [{ category: 'cryovial', capacity: 20 }],
      temperatureCategory
    })
  deepFreezer = await equipment('UNSETTEST Deep Freezer', 'deep_freezer')
  fridge = await equipment('UNSETTEST Fridge', 'fridge')
  createdIds.push(deepFreezer._id, fridge._id)

  box = await ContainerService.createContainer({
    containerType: 'Compartment', classification: 'Sample', name: 'UNSETTEST Box',
    parentSlug: deepFreezer.slug, parentKind: 'equipment',
    temperatureCategory: 'deep_freezer',
    capacity: [{ layout: 'count', childKind: 'item', type: 'cryovial', capacity: 5 }]
  }, user)
  createdIds.push(box._id)
})

afterAll(async () => {
  await cleanupFixture(createdIds)
})

describe('unsetting the temperature category', () => {
  it('rejects switching a container to a category its parent does not have', async () => {
    await expect(ContainerService.updateContainer({ containerSlug: box.slug, temperatureCategory: 'fridge' }, user))
      .rejects.toThrow(/requires a parent with the same temperature/)
  })

  it('leaves the category untouched when it is omitted', async () => {
    const updated = await ContainerService.updateContainer({ containerSlug: box.slug, description: 'still cold' }, user)
    expect(updated.temperatureCategory).toBe('deep_freezer')
  })

  it('clears the category with null, after which the container can move to another temperature', async () => {
    const updated = await ContainerService.updateContainer({ containerSlug: box.slug, temperatureCategory: null }, user)
    expect(updated.temperatureCategory).toBeNull()
    expect(updated.temperatureCelsius).toBeNull()

    const moved = await ContainerService.moveContainer(
      { containerSlug: [box.slug], newParentSlug: fridge.slug, newParentKind: 'equipment' } as Parameters<typeof ContainerService.moveContainer>[0],
      user
    )
    expect(moved[0]?.parent?.id).toBe(fridge._id)
  })

  it('clears an item category the same way', async () => {
    const item = await ItemService.createItem({
      category: 'cryovial', classification: 'Sample', name: 'UNSETTEST Vial',
      parentSlug: fridge.slug, parentKind: 'equipment',
      temperatureCategory: null
    } as Parameters<typeof ItemService.createItem>[0], user)
    createdIds.push(item._id)
    const withCategory = await ItemService.updateItem({ itemSlug: item.slug, temperatureCategory: 'fridge' }, user)
    expect(withCategory.temperatureCategory).toBe('fridge')
    const cleared = await ItemService.updateItem({ itemSlug: item.slug, temperatureCategory: null }, user)
    expect(cleared.temperatureCategory).toBeNull()
  })

  it('clears an equipment category with null', async () => {
    const cleared = await EquipmentService.updateEquipment({ equipmentSlug: fridge.slug, temperatureCategory: null })
    expect(cleared.temperatureCategory).toBeNull()
    expect(cleared.temperatureCelsius).toBeNull()
  })
})

describe('unsetting the classification', () => {
  it('leaves the classification untouched when omitted and clears it with null (container)', async () => {
    const kept = await ContainerService.updateContainer({ containerSlug: box.slug, description: 'x' }, user)
    expect(kept.classification).toBe('Sample')
    const cleared = await ContainerService.updateContainer({ containerSlug: box.slug, classification: null }, user)
    expect(cleared.classification).toBeNull()
  })

  it('registers a container without a classification', async () => {
    const created = await ContainerService.createContainer({
      containerType: 'Compartment', name: 'UNSETTEST Plain',
      parentSlug: fridge.slug, parentKind: 'equipment'
    } as Parameters<typeof ContainerService.createContainer>[0], user)
    createdIds.push(created._id)
    expect(created.classification).toBeNull()
  })

  it('clears an item classification with null', async () => {
    const item = await ItemService.createItem({
      category: 'cryovial', classification: 'Reagent', name: 'UNSETTEST Classified',
      parentSlug: fridge.slug, parentKind: 'equipment'
    } as Parameters<typeof ItemService.createItem>[0], user)
    createdIds.push(item._id)
    expect(item.classification).toBe('Reagent')
    const cleared = await ItemService.updateItem({ itemSlug: item.slug, classification: null }, user)
    expect(cleared.classification).toBeNull()
  })
})
