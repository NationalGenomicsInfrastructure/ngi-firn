/*
 * Inventory Items Router - Table of Contents
 * ********************************************
 *
 * ITEM QUERIES (authedProcedure):
 * getItemBySlug - Fetch one item by slug
 * getItemsByEquipment - List direct item children of equipment
 * getItemsByParent - List direct item children of a container
 * getAllItems - List all items
 * getAcceptedItemCapacity - List item capacity categories accepted by a parent
 * getMoveTargets / getMoveTargetsForItems - List valid single/batch destinations
 * getItemPlacementTargets - List parents that can take N new items of a type and temperature
 * getBatchSlotPreview - Show the grid slots a batch of new items would take
 * getItemActionLog - Fetch complete action history
 * getItemProjectRefs - Fetch resolved project details
 * getExpiryCandidates - Items that could be marked expired (past expiry date, or all projects closed)
 *
 * ITEM MUTATIONS (firnUserProcedure):
 * createItem, registerExpectedItem, createItemBatch, registerExpectedItemBatch, updateItem, moveItem, locateItem, placeItem, alterItem
 * addProjectRef, removeProjectRef
 *
 * ITEM MUTATIONS (adminProcedure):
 * deleteItem - Best-effort batch deletion
 */

import { z } from 'zod'
import { createTRPCRouter, authedProcedure, firnUserProcedure, adminFirnUserProcedure } from '../../init'
import {
  alterItemSchema,
  batchSlotPreviewSchema,
  createItemBatchSchema,
  createItemSchema,
  registerExpectedItemBatchSchema,
  registerExpectedItemSchema,
  deleteItemSchema,
  expiryCandidatesSchema,
  itemMoveTargetsBatchSchema,
  itemMoveTargetsSchema,
  itemPlacementTargetsSchema,
  locateItemSchema,
  moveItemSchema,
  updateItemSchema
} from '~~/schemas/inventory/items'
import { acceptedChildrenSchema } from '~~/schemas/inventory/container'
import type {
  AcceptedChildCapacity,
  DisplayInventoryActionLogEntry,
  DisplayInventoryItem,
  ExpiryCandidates,
  InventoryProjectRef,
  ItemMoveTarget
} from '~~/types/inventory'

/* Convert a stored item to its client-safe projection through the batch-aware service helper. */
async function toDisplay(item: import('~~/types/inventory').InventoryItem): Promise<DisplayInventoryItem> {
  const { ItemService } = await import('../../../crud/inventory/items.server')
  const [display] = await ItemService.convertMultipleToDisplayItems([item])
  if (!display) {
    throw new Error(`Failed to convert item "${item.slug}" for display.`)
  }
  return display
}

/* The batch variant of toDisplay: one conversion pass for every created item. */
async function toDisplayMany(items: import('~~/types/inventory').InventoryItem[]): Promise<DisplayInventoryItem[]> {
  const { ItemService } = await import('../../../crud/inventory/items.server')
  return await ItemService.convertMultipleToDisplayItems(items)
}

export const itemsRouter = createTRPCRouter({

  // Item queries

  getItemBySlug: authedProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .query(async ({ input }): Promise<DisplayInventoryItem | null> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      const item = await ItemService.getItemBySlug(input.slug)
      return item ? await toDisplay(item) : null
    }),

  getItemsByEquipment: authedProcedure
    .input(z.object({ equipmentSlug: z.string().min(1) }))
    .query(async ({ input }): Promise<DisplayInventoryItem[]> => {
      const { EquipmentService } = await import('../../../crud/inventory/equipment.server')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      const equipment = await EquipmentService.getEquipmentBySlug(input.equipmentSlug)
      if (!equipment) return []
      return await ItemService.convertMultipleToDisplayItems(
        await ItemService.getItemsByParent(equipment._id, 'equipment')
      )
    }),

  getItemsByParent: authedProcedure
    .input(z.object({ parentSlug: z.string().min(1) }))
    .query(async ({ input }): Promise<DisplayInventoryItem[]> => {
      const { ContainerService } = await import('../../../crud/inventory/containers.server')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      const parent = await ContainerService.getContainerBySlug(input.parentSlug)
      if (!parent) return []
      return await ItemService.convertMultipleToDisplayItems(
        await ItemService.getItemsByParent(parent._id, 'container')
      )
    }),

  getAllItems: authedProcedure
    .query(async (): Promise<DisplayInventoryItem[]> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.convertMultipleToDisplayItems(await ItemService.getAllItems())
    }),

  getAcceptedItemCapacity: authedProcedure
    .input(acceptedChildrenSchema)
    .query(async ({ input }): Promise<AcceptedChildCapacity[]> => {
      const { ContainerService } = await import('../../../crud/inventory/containers.server')
      const capacities = await ContainerService.getAcceptedChildCapacity(input.parentSlug, input.parentKind)
      return capacities.filter(capacity => capacity.childKind === 'item')
    }),

  getMoveTargets: authedProcedure
    .input(itemMoveTargetsSchema)
    .query(async ({ input }): Promise<ItemMoveTarget[]> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.getMoveTargetsForItem(input.itemSlug)
    }),

  getItemPlacementTargets: authedProcedure
    .input(itemPlacementTargetsSchema)
    .query(async ({ input }): Promise<ItemMoveTarget[]> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.getItemPlacementTargets(input)
    }),

  getBatchSlotPreview: authedProcedure
    .input(batchSlotPreviewSchema)
    .query(async ({ input }) => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.previewBatchSlots(input)
    }),

  getMoveTargetsForItems: authedProcedure
    .input(itemMoveTargetsBatchSchema)
    .query(async ({ input }): Promise<ItemMoveTarget[]> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.getMoveTargetsForItems(input.itemSlug)
    }),

  getItemActionLog: authedProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .query(async ({ input }): Promise<DisplayInventoryActionLogEntry[]> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.getItemActionLog(input.slug)
    }),

  getExpiryCandidates: authedProcedure
    .input(expiryCandidatesSchema)
    .query(async ({ input }): Promise<ExpiryCandidates> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.getExpiryCandidates(input.closedForDays)
    }),

  getItemProjectRefs: authedProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .query(async ({ input }): Promise<InventoryProjectRef[]> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.getItemProjectRefs(input.slug)
    }),

  // Item mutations — firnUserProcedure (user identity recorded in action log)

  createItem: firnUserProcedure
    .input(createItemSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayInventoryItem> => {
      if (!ctx.firnUser) throw new Error('User context is required to create an item.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await toDisplay(await ItemService.createItem(input, ctx.firnUser))
    }),

  registerExpectedItem: firnUserProcedure
    .input(registerExpectedItemSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayInventoryItem> => {
      if (!ctx.firnUser) throw new Error('User context is required to register an item.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await toDisplay(await ItemService.registerExpectedItem(input, ctx.firnUser))
    }),

  createItemBatch: firnUserProcedure
    .input(createItemBatchSchema)
    .mutation(async ({ input, ctx }): Promise<{ items: DisplayInventoryItem[], scattered: boolean }> => {
      if (!ctx.firnUser) throw new Error('User context is required to create items.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      const { items, scattered } = await ItemService.createItemBatch(input, ctx.firnUser)
      return { items: await toDisplayMany(items), scattered }
    }),

  registerExpectedItemBatch: firnUserProcedure
    .input(registerExpectedItemBatchSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayInventoryItem[]> => {
      if (!ctx.firnUser) throw new Error('User context is required to register items.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await toDisplayMany(await ItemService.registerExpectedItemBatch(input, ctx.firnUser))
    }),

  updateItem: firnUserProcedure
    .input(updateItemSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayInventoryItem> => {
      if (!ctx.firnUser) throw new Error('User context is required to update an item.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await toDisplay(await ItemService.updateItem(input, ctx.firnUser))
    }),

  moveItem: firnUserProcedure
    .input(moveItemSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayInventoryItem[]> => {
      if (!ctx.firnUser) throw new Error('User context is required to move items.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.convertMultipleToDisplayItems(await ItemService.moveItem(input, ctx.firnUser))
    }),

  locateItem: firnUserProcedure
    .input(locateItemSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayInventoryItem[]> => {
      if (!ctx.firnUser) throw new Error('User context is required to locate items.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.convertMultipleToDisplayItems(await ItemService.locateItem(input, ctx.firnUser))
    }),

  placeItem: firnUserProcedure
    .input(locateItemSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayInventoryItem[]> => {
      if (!ctx.firnUser) throw new Error('User context is required to place items.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.convertMultipleToDisplayItems(await ItemService.placeItem(input, ctx.firnUser))
    }),

  alterItem: firnUserProcedure
    .input(alterItemSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayInventoryItem[]> => {
      if (!ctx.firnUser) throw new Error('User context is required to alter items.')
      const { ItemService } = await import('../../../crud/inventory/items.server')
      return await ItemService.convertMultipleToDisplayItems(await ItemService.alterItem(input, ctx.firnUser))
    }),

  addProjectRef: firnUserProcedure
    .input(z.object({
      itemSlug: z.string().min(1),
      projectId: z.string().min(1, { message: 'LIMS project identifier is required' })
    }))
    .mutation(async ({ input }): Promise<DisplayInventoryItem | null> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      const item = await ItemService.addProjectRef(input.itemSlug, input.projectId)
      return item ? await toDisplay(item) : null
    }),

  removeProjectRef: firnUserProcedure
    .input(z.object({
      itemSlug: z.string().min(1),
      projectId: z.string().min(1, { message: 'LIMS project identifier is required' })
    }))
    .mutation(async ({ input }): Promise<DisplayInventoryItem | null> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      const item = await ItemService.removeProjectRef(input.itemSlug, input.projectId)
      return item ? await toDisplay(item) : null
    }),

  // Item mutations — adminProcedure

  deleteItem: adminFirnUserProcedure
    .input(deleteItemSchema)
    .mutation(async ({ input, ctx }): Promise<{ deleted: DisplayInventoryItem[], failures: { slug: string, error: string }[] }> => {
      const { ItemService } = await import('../../../crud/inventory/items.server')
      const { deleted, failures } = await ItemService.deleteItem(input, ctx.firnUser)
      return {
        deleted: await ItemService.convertMultipleToDisplayItems(deleted),
        failures
      }
    })
})
