/*
 * Integration test for batch item registration: slot runs on a grid, all-or-none writes,
 * and expected-item batches. Runs against the isolated test CouchDB (see tests/setup/integration.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { EquipmentService } from '../../server/crud/inventory/equipment.server'
import { ContainerService } from '../../server/crud/inventory/containers.server'
import { ItemService } from '../../server/crud/inventory/items.server'
import { getGridOccupancy } from '../../server/crud/inventory/grid.server'
import type { Container, StorageEquipment } from '../../types/inventory'
import type { FirnUser } from '../../types/auth'
import type { CreateItemBatchSchemaInput } from '../../schemas/inventory/items'
import { cleanupFixture, setupBaseFixture } from './fixtures'

const createdIds: string[] = []
let user: FirnUser
let equip: StorageEquipment
let gridCount = 0

beforeAll(async () => {
  const base = await setupBaseFixture()
  user = base.user
  createdIds.push(...base.createdIds)

  equip = await EquipmentService.createEquipment({
    parentSlug: base.room.slug,
    equipmentType: 'Freezer',
    name: 'BATCHTEST Freezer',
    capacity: [{ type: 'Compartment', capacity: 20 }],
    itemCapacity: [{ category: 'cryovial', capacity: 200 }],
    temperatureCategory: 'deep_freezer'
  })
  createdIds.push(equip._id)
})

afterAll(async () => {
  await cleanupFixture(createdIds)
})

async function makeGrid(rows: number, columns: number): Promise<Container> {
  gridCount += 1
  const grid = await ContainerService.createContainer({
    containerType: 'Compartment', classification: 'Sample', name: `BATCHTEST Grid ${gridCount}`,
    parentSlug: equip.slug, parentKind: 'equipment',
    capacity: [{ layout: 'grid', childKind: 'item', type: 'cryovial', rows, columns, levels: 1 }]
  }, user)
  createdIds.push(grid._id)
  return grid
}

async function occupy(grid: Container, row: number, column: number): Promise<void> {
  const item = await ItemService.createItem({
    category: 'cryovial', name: `BATCHTEST Blocker ${row}-${column}`,
    parentSlug: grid.slug, parentKind: 'container', position: { row, column, level: 1 }
  } as Parameters<typeof ItemService.createItem>[0], user)
  createdIds.push(item._id)
}

function batchOf(grid: Container, names: string[], extra: Partial<CreateItemBatchSchemaInput> = {}): CreateItemBatchSchemaInput {
  return {
    category: 'cryovial',
    parentSlug: grid.slug,
    parentKind: 'container',
    entries: names.map(name => ({ name })),
    ...extra
  } as CreateItemBatchSchemaInput
}

const cells = (items: { position: { row: number, column: number } | null }[]) =>
  items.map(item => [item.position?.row, item.position?.column])

async function storedCount(grid: Container): Promise<number | undefined> {
  const fresh = await ContainerService.getContainerBySlug(grid.slug)
  return fresh?.capacity?.find(entry => entry.layout === 'grid')?.stored
}

describe('createItemBatch on a grid', () => {
  it('fills consecutive slots of an empty grid', async () => {
    const grid = await makeGrid(3, 3)
    const { items, scattered } = await ItemService.createItemBatch(batchOf(grid, ['P1', 'P2', 'P3']), user)
    createdIds.push(...items.map(item => item._id))
    expect(cells(items)).toEqual([[1, 1], [1, 2], [1, 3]])
    expect(scattered).toBe(false)
    expect(await storedCount(grid)).toBe(3)
  })

  it('skips a hole that is too small and wraps onto the next row', async () => {
    const grid = await makeGrid(3, 3)
    await occupy(grid, 1, 2)
    const { items, scattered } = await ItemService.createItemBatch(batchOf(grid, ['P1', 'P2', 'P3']), user)
    createdIds.push(...items.map(item => item._id))
    expect(cells(items)).toEqual([[1, 3], [2, 1], [2, 2]])
    expect(scattered).toBe(false)
  })

  it('begins at the chosen start position and skips occupied cells', async () => {
    const grid = await makeGrid(3, 3)
    await occupy(grid, 2, 2)
    const { items, scattered } = await ItemService.createItemBatch(
      batchOf(grid, ['P1', 'P2', 'P3'], { startPosition: { row: 2, column: 1, level: 1 } }), user)
    createdIds.push(...items.map(item => item._id))
    expect(cells(items)).toEqual([[2, 1], [2, 3], [3, 1]])
    expect(scattered).toBe(true)
  })

  it('falls back to scattered slots when no contiguous run exists', async () => {
    const grid = await makeGrid(2, 2)
    await occupy(grid, 1, 2)
    await occupy(grid, 2, 2)
    const { items, scattered } = await ItemService.createItemBatch(batchOf(grid, ['P1', 'P2']), user)
    createdIds.push(...items.map(item => item._id))
    expect(cells(items)).toEqual([[1, 1], [2, 1]])
    expect(scattered).toBe(true)
  })

  it('refuses a batch that exceeds the free capacity before writing anything', async () => {
    const grid = await makeGrid(2, 2)
    await occupy(grid, 1, 1)
    await expect(ItemService.createItemBatch(batchOf(grid, ['P1', 'P2', 'P3', 'P4']), user)).rejects.toThrow()
    expect(await storedCount(grid)).toBe(1)
    expect(await getGridOccupancy(grid._id)).toHaveLength(1)
  })

  it('refuses a start position outside the grid', async () => {
    const grid = await makeGrid(2, 2)
    await expect(ItemService.createItemBatch(
      batchOf(grid, ['P1', 'P2'], { startPosition: { row: 5, column: 5, level: 1 } }), user)).rejects.toThrow(/outside/)
  })
})

describe('previewBatchSlots', () => {
  const preview = (grid: Container, count: number, startPosition?: { row: number, column: number, level: number }) =>
    ItemService.previewBatchSlots({ parentSlug: grid.slug, category: 'cryovial', count, startPosition })
  const slots = (result: Awaited<ReturnType<typeof preview>>) => result?.positions.map(position => [position.row, position.column])

  it('shows the run an empty grid would give, and creates exactly that', async () => {
    const grid = await makeGrid(3, 3)
    const result = await preview(grid, 3)
    expect(slots(result)).toEqual([[1, 1], [1, 2], [1, 3]])
    expect(result).toMatchObject({ scattered: false, hasRoom: true })
    const { items } = await ItemService.createItemBatch(batchOf(grid, ['P1', 'P2', 'P3']), user)
    createdIds.push(...items.map(item => item._id))
    expect(cells(items)).toEqual(slots(result))
  })

  it('wraps onto the next row around an occupied cell', async () => {
    const grid = await makeGrid(3, 3)
    await occupy(grid, 1, 2)
    expect(slots(await preview(grid, 3))).toEqual([[1, 3], [2, 1], [2, 2]])
  })

  it('follows a chosen start and reports a scattered run', async () => {
    const grid = await makeGrid(3, 3)
    await occupy(grid, 2, 2)
    const result = await preview(grid, 3, { row: 2, column: 1, level: 1 })
    expect(slots(result)).toEqual([[2, 1], [2, 3], [3, 1]])
    expect(result?.scattered).toBe(true)
  })

  it('reports no room as a result instead of failing', async () => {
    const grid = await makeGrid(2, 2)
    await occupy(grid, 1, 1)
    expect(await preview(grid, 4)).toEqual({ positions: [], scattered: false, hasRoom: false })
    expect(await preview(grid, 3, { row: 2, column: 1, level: 1 })).toMatchObject({ hasRoom: false })
  })

  it('has nothing to show for a parent without a grid for the type', async () => {
    const grid = await makeGrid(2, 2)
    expect(await ItemService.previewBatchSlots({ parentSlug: grid.slug, category: 'plate', count: 2 })).toBeNull()
  })
})

describe('createItemBatch barcodes and rollback', () => {
  it('refuses a barcode that is repeated within the batch', async () => {
    const grid = await makeGrid(2, 2)
    const input = batchOf(grid, ['P1', 'P2'])
    input.entries = [{ name: 'P1', barcode: 'BATCHTEST-X1' }, { name: 'P2', barcode: ' batchtest-x1 ' }]
    await expect(ItemService.createItemBatch(input, user)).rejects.toThrow(/more than once/)
    expect(await storedCount(grid)).toBe(0)
  })

  it('leaves nothing behind when a later entry fails', async () => {
    const grid = await makeGrid(3, 3)
    const existing = await ItemService.registerExpectedItem({
      category: 'cryovial', name: 'BATCHTEST Holder', barcode: 'BATCHTEST-TAKEN-001'
    } as Parameters<typeof ItemService.registerExpectedItem>[0], user)
    createdIds.push(existing._id)

    const input = batchOf(grid, ['P1', 'P2', 'P3'])
    input.entries = [{ name: 'P1' }, { name: 'P2' }, { name: 'P3', barcode: 'BATCHTEST-TAKEN-001' }]
    await expect(ItemService.createItemBatch(input, user)).rejects.toThrow()

    expect(await ItemService.getItemsByParent(grid._id, 'container')).toHaveLength(0)
    expect(await getGridOccupancy(grid._id)).toHaveLength(0)
    expect(await storedCount(grid)).toBe(0)
  })
})

describe('registerExpectedItemBatch', () => {
  it('registers every item as awaiting placement without a parent', async () => {
    const items = await ItemService.registerExpectedItemBatch({
      category: 'plate',
      entries: [{ name: 'BATCHTEST Plate 1' }, { name: 'BATCHTEST Plate 2' }, { name: 'BATCHTEST Plate 3' }]
    } as Parameters<typeof ItemService.registerExpectedItemBatch>[0], user)
    createdIds.push(...items.map(item => item._id))
    expect(items.map(item => item.status)).toEqual(['awaiting_placement', 'awaiting_placement', 'awaiting_placement'])
    expect(items.every(item => item.parent === null)).toBe(true)
  })
})
