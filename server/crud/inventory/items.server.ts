import { couchDB, generateCouchDocId, generateSlug } from '../../database/couchdb'
import { assertParentAcceptsChildren, ContainerService, type ResolvedParent } from './containers.server'
import { EquipmentService } from './equipment.server'
import { deriveGridLabel, isSlotOccupied, isWithinGrid } from './grid.server'
import { invalidateStepsAfterDelete } from '../tasks/invalidation.server'
import {
  buildAlterActionNotes,
  defaultRelocationNote,
  createInventoryChangeRecords,
  createModifyActionLogEntry,
  createPlacementChangeRecords,
  activeReservationOwnerId,
  reservationBlockedMessage
} from './logging.server'
import { ProjectService } from '../projects.server'
import { BarcodeService } from './barcodes.server'
import { resolveActionLogUsers, resolveUserDisplayName, toParentRef, toUserRef } from './relations.server'
import {
  type InventoryExecutionContext,
  type HoldEnforcementOptions,
  allocatableCount,
  allocatableGridSlots,
  allowedClaimOwner,
  assertGridCellUnheld,
  assertTargetWritable,
  executionAllowance,
  executionReceiptFields,
  findFirstFreeUnheldGridSlot,
  findGridSlotRun
} from './reservations.server'
import { liveTargetHold, reservedSlotCount } from './reservationState'
import type {
  Container,
  DisplayInventoryActionLogEntry,
  DisplayInventoryItem,
  ExpiryCandidate,
  ExpiryCandidates,
  GridPosition,
  InventoryActiveFlag,
  InventoryItem,
  ItemMoveTarget,
  InventoryProjectRef,
  SerializedEntityRef,
  StorageEquipment
} from '../../../types/inventory'
import type { FirnUser } from '../../../types/auth'
import type {
  AlterItemSchemaInput,
  BatchItemEntry,
  BatchSlotPreviewSchemaInput,
  CreateItemBatchSchemaInput,
  CreateItemSchemaInput,
  DeleteItemSchemaInput,
  ItemParentKind,
  ItemPlacementTargetsSchemaInput,
  ItemType,
  LocateItemSchemaInput,
  MoveItemSchemaInput,
  RegisterExpectedItemBatchSchemaInput,
  RegisterExpectedItemSchemaInput,
  UpdateItemSchemaInput
} from '~~/schemas/inventory/items'
import type { InventoryActionType, InventoryStatusType, PlacementAction } from '~~/schemas/inventory/metadata'
import {
  allowedActionsForStatus,
  isAlterAction,
  isPlacedStatus,
  isVacatingAction,
  requiresLogComment,
  statusFromAction
} from '~~/schemas/inventory/metadata'
import { DateTime } from 'luxon'
import { normalizeBarcode } from '~~/schemas/inventory/barcode'
import { normalizeStoredCelsius, resolveEffectiveCelsius, temperaturesCompatible, formatTemperature } from '~~/schemas/inventory/temperature'
import type { TemperatureCategory } from '~~/schemas/inventory/temperature'

/*
 * ItemService - Table of Contents
 * ********************************
 *
 * TYPE GUARDS AND RETRIEVAL:
 * isInventoryItem(doc) - Check whether a fetched document is an InventoryItem
 * getItem(id) - Fetch one item document by ID
 * getItemBySlug(slug) - Fetch one item document by slug
 * getItemByBarcode(barcode) - Fetch one item document by barcode
 * getItemsByParent(parentDocumentId, parentKind) - List direct item children of a parent
 * getAllItems() - List all inventory items
 *
 * PARENT PLACEMENT AND CAPACITY:
 * resolveItemParent(slug, kind) - Resolve an equipment/container parent
 * resolveItemPlacement(parent, position, category) - Validate or allocate a parent grid slot
 * adjustParentOccupancy(...) - Reserve or release a resolved parent's item capacity
 * adjustParentRefOccupancy(...) - Reserve or release a stored parent reference's capacity
 * assertBatchCapacityAvailable(parent, items) - Validate a shared destination for a batch
 * assertUniqueBatchBarcodes(entries) - Refuse a batch that repeats a supplied barcode
 * rollBackCreatedItems(created, firnUser) - Delete the items of a batch that failed partway
 * getMoveTargetsForItem(slug) - List parents that can accept one item
 * getMoveTargetsForItems(slugs) - List parents that can accept an item batch
 * getItemPlacementTargets(input) - List parents that can take N new items of a type and temperature
 * findPlacementTargets(need) - Shared filter and ranking behind both target lists
 *
 * CREATE, UPDATE, DELETE, AND MOVE:
 * createItem(input, firnUser) - Register an item and reserve parent capacity
 * registerExpectedItem(input, firnUser) - Register an item that has not been received yet (unplaced)
 * findBatchRun(parent, category, count, start) - Choose the slots of a batch in a grid parent
 * previewBatchSlots(input) - Show where a batch would go, without creating anything
 * createItemBatch(input, firnUser) - Register several items in one parent, kept together on a grid; all or none
 * registerExpectedItemBatch(input, firnUser) - Register several expected items; all or none
 * updateItem(updates, firnUser) - Update item metadata and append field changes to its audit log
 * deleteItem(input) - Delete items and release each parent's capacity
 * moveItem(input, firnUser) - Re-home one or more items in a strict-atomic batch
 * locateItem(input, firnUser) - Re-place lost items and restore available status
 * placeItem(input, firnUser) - Store expected items for the first time
 * alterItem(input, firnUser) - Apply lifecycle actions, flags, and audit entries
 *
 * PROJECT REFERENCES AND DISPLAY:
 * addProjectRef(slug, projectId) - Link a LIMS project to an item
 * removeProjectRef(slug, projectId) - Remove a LIMS project link
 * convertToDisplayItem(item, parent, recentActionLog) - Build a client-safe projection
 * convertMultipleToDisplayItems(items) - Batch-convert items with parents and audit users
 * getItemActionLog(slug) - Retrieve the full enriched audit history
 * getItemProjectRefs(slug) - Retrieve full referenced-project details
 *
 * LIFECYCLE SUGGESTIONS:
 * getExpiryCandidates(closedForDays) - Items that could be marked expired (past expiry date, or all projects closed)
 */

export type DeleteItemResult = {
  deleted: InventoryItem[]
  failures: { slug: string, error: string }[]
}

export type CreateItemBatchResult = {
  items: InventoryItem[]
  /* True when the grid had no contiguous free run, so the items are not side by side. */
  scattered: boolean
}

const RECENT_LOG_ENTRIES = 10

/* Log a failed compensating operation without hiding the original write failure. */
function logRollbackFailure(operation: string, error: unknown): void {
  console.error(`Failed to roll back item ${operation}:`, error)
}

/* Check whether a fetched CouchDB document is an inventory item. */
function isInventoryItem(doc: unknown): doc is InventoryItem {
  return !!doc
    && typeof doc === 'object'
    && (doc as Partial<InventoryItem>).type === 'inventoryItem'
}

/* Query item documents by [type, slug] using the inventory view index. */
async function queryItemsBySlug(slug: string): Promise<InventoryItem[]> {
  const result = await couchDB.queryView<[string, string], null, InventoryItem>(
    'firn-inventory',
    'by_slug',
    { key: ['inventoryItem', slug], include_docs: true, reduce: false }
  )
  return result.rows.map(row => row.doc).filter((doc): doc is InventoryItem => isInventoryItem(doc))
}

/* Resolve the direct equipment/container parent selected by public slug. */
async function resolveItemParent(parentSlug: string, parentKind: ItemParentKind): Promise<ResolvedParent> {
  return ContainerService.resolveParent(parentSlug, parentKind)
}

/*
 * Validate a container parent's item acceptance and determine the item's placement.
 * Equipment currently has no item-capacity model, so direct equipment items are unpositioned.
 */
async function resolveItemPlacement(
  parent: ResolvedParent,
  proposedPosition: GridPosition | null | undefined,
  category: ItemType,
  holdOptions: HoldEnforcementOptions = {}
): Promise<GridPosition | null> {
  if (parent.kind === 'equipment') {
    return null
  }

  const entry = parent.doc.capacity?.find(
    capacityEntry => capacityEntry.childKind === 'item' && capacityEntry.type === category
  )
  if (!entry) {
    throw new Error(`Container "${parent.doc.slug}" does not accept items of type "${category}".`)
  }
  if (entry.layout !== 'grid') {
    return null
  }

  const dimensions = { rows: entry.rows, columns: entry.columns, levels: entry.levels ?? 1 }
  if (proposedPosition) {
    if (!isWithinGrid(proposedPosition, dimensions)) {
      throw new Error(
        `Position (row ${proposedPosition.row}, column ${proposedPosition.column}, level ${proposedPosition.level ?? 1}) is outside the ${entry.rows}x${entry.columns}x${entry.levels ?? 1} grid of "${parent.doc.slug}".`
      )
    }
    if (await isSlotOccupied(parent.doc._id, proposedPosition)) {
      throw new Error(
        `Slot (row ${proposedPosition.row}, column ${proposedPosition.column}, level ${proposedPosition.level ?? 1}) in "${parent.doc.slug}" is already occupied.`
      )
    }
    // An explicitly requested slot that planned task work has reserved is refused up front.
    assertGridCellUnheld(parent.doc, proposedPosition, holdOptions)
    return {
      row: proposedPosition.row,
      column: proposedPosition.column,
      level: proposedPosition.level,
      label: proposedPosition.label ?? deriveGridLabel(proposedPosition.row, proposedPosition.column, proposedPosition.level)
    }
  }

  // Auto-placement skips cells reserved for planned task work, so it keeps working around them.
  const position = await findFirstFreeUnheldGridSlot(parent.doc, entry, allowedClaimOwner(holdOptions))
  if (!position) {
    throw new Error(`Grid container "${parent.doc.slug}" is full; no free slot for an item of type "${category}".`)
  }
  return position
}

function assertTemperatureCompatible(
  item: { category: TemperatureCategory | null, celsius: number | null },
  parent: ResolvedParent
): void {
  const compatible = temperaturesCompatible(item, {
    category: parent.doc.temperatureCategory,
    celsius: parent.doc.temperatureCelsius
  })
  if (!compatible) {
    throw new Error(
      `Item temperature (${formatTemperature(item.category, item.celsius)}) requires a parent with the same temperature. Unset its temperature if it may be stored anywhere.`
    )
  }
}

/*
 * Change capacity on a resolved parent. Count containers track per category; grid
 * containers track occupied positions. Equipment intentionally does not track items.
 */
async function adjustParentOccupancy(
  parent: ResolvedParent,
  category: ItemType,
  position: GridPosition | null,
  delta: number,
  holdOptions: HoldEnforcementOptions = {}
): Promise<void> {
  if (parent.kind === 'equipment') {
    await EquipmentService.adjustItemStoredCount(parent.doc._id, category, delta, holdOptions)
    return
  }
  if (position) {
    await ContainerService.adjustOccupancy(parent.doc._id, position, delta, holdOptions)
    return
  }
  await ContainerService.adjustStoredCount(parent.doc._id, category, delta, holdOptions)
}

/* Apply capacity changes when only a stored item parent reference is available. */
async function adjustParentRefOccupancy(
  parentRef: InventoryItem['parent'],
  position: GridPosition | null | undefined,
  category: ItemType,
  delta: number
): Promise<void> {
  if (!parentRef) {
    return
  }
  if (parentRef.type === 'storageEquipment') {
    await EquipmentService.adjustItemStoredCount(parentRef.id, category, delta)
    return
  }
  if (position) {
    await ContainerService.adjustOccupancy(parentRef.id, position, delta)
    return
  }
  await ContainerService.adjustStoredCount(parentRef.id, category, delta)
}

/* Ensure a shared container destination can accept every item before a batch move begins. */
function assertBatchCapacityAvailable(
  parent: ResolvedParent,
  items: Pick<InventoryItem, 'category'>[],
  holdOptions: HoldEnforcementOptions = {}
): void {
  if (parent.kind === 'equipment') {
    return
  }
  // Capacity reserved by planned task work is not available to a batch (except to the step that owns it).
  const own = allowedClaimOwner(holdOptions)

  const neededByType = new Map<string, number>()
  for (const item of items) {
    neededByType.set(item.category, (neededByType.get(item.category) ?? 0) + 1)
  }

  const capacity = parent.doc.capacity ?? []
  const gridEntry = capacity.find(entry => entry.layout === 'grid')
  if (gridEntry?.layout === 'grid') {
    let totalNeeded = 0
    for (const [type, count] of neededByType) {
      if (gridEntry.childKind !== 'item' || gridEntry.type !== type) {
        throw new Error(`Container "${parent.doc.slug}" does not accept items of type "${type}".`)
      }
      totalNeeded += count
    }
    const available = allocatableGridSlots(parent.doc, gridEntry, own)
    if (available < totalNeeded) {
      throw new Error(`Grid container "${parent.doc.slug}" has only ${available} free slot(s); ${totalNeeded} requested.`)
    }
    return
  }

  for (const [type, count] of neededByType) {
    const entry = capacity.find(
      capacityEntry => capacityEntry.layout === 'count'
        && capacityEntry.childKind === 'item'
        && capacityEntry.type === type
    )
    if (!entry || entry.layout !== 'count') {
      throw new Error(`Container "${parent.doc.slug}" does not accept items of type "${type}".`)
    }
    const available = allocatableCount(parent.doc, type, 'item', own) ?? entry.capacity - entry.stored
    if (available < count) {
      throw new Error(`Container "${parent.doc.slug}" has room for ${available} more items of type "${type}"; ${count} requested.`)
    }
  }
}

/*
 * Refuse a batch that supplies the same barcode twice. Barcodes are compared the way they are
 * stored (trimmed, lower-cased); a blank one means "generate", so it never collides. Collisions
 * with existing documents are left to BarcodeService.resolveBarcodeForCreate.
 */
function assertUniqueBatchBarcodes(entries: BatchItemEntry[]): void {
  const seen = new Set<string>()
  for (const entry of entries) {
    const barcode = normalizeBarcode(entry.barcode ?? '')
    if (!barcode) continue
    if (seen.has(barcode)) {
      throw new Error(`Barcode "${entry.barcode?.trim()}" is used more than once in this batch.`)
    }
    seen.add(barcode)
  }
}

/* Remove the items a failed batch already wrote, releasing their parent capacity. */
async function rollBackCreatedItems(created: InventoryItem[], firnUser: FirnUser): Promise<void> {
  if (created.length === 0) return
  try {
    const { failures } = await ItemService.deleteItem({ itemSlug: created.map(item => item.slug) }, firnUser)
    for (const failure of failures) {
      logRollbackFailure(`batch item "${failure.slug}"`, failure.error)
    }
  }
  catch (rollbackError) {
    logRollbackFailure('batch creation', rollbackError)
  }
}

/*
 * Move one item using destination reservation → item write → source release ordering.
 * Compensating writes preserve capacity consistency when a later step fails.
 */
async function moveItemOne(
  existing: InventoryItem,
  newParent: ResolvedParent,
  requestedPosition: GridPosition | null,
  firnUser: FirnUser,
  logComment: string | null | undefined,
  options: {
    actionType?: InventoryActionType
    newStatus?: InventoryStatusType
    arrivalDate?: string
    execution?: InventoryExecutionContext
  } = {}
): Promise<InventoryItem> {
  const formerParent = await ContainerService.resolveParentRef(existing.parent)
  if (existing.parent && !formerParent) {
    throw new Error(`Parent for item "${existing.slug}" (ID: ${existing.parent.id}) could not be resolved.`)
  }
  assertParentAcceptsChildren(newParent)
  // A task step executing this move passes through its own destination reservation; everyone else
  // is held to the reservations on the destination.
  const holdOptions = executionAllowance(options.execution)
  const position = await resolveItemPlacement(newParent, requestedPosition, existing.category, holdOptions)
  assertTemperatureCompatible({ category: existing.temperatureCategory, celsius: existing.temperatureCelsius }, newParent)
  await adjustParentOccupancy(newParent, existing.category, position, 1, holdOptions)

  const now = new Date().toISOString()
  const actionType = options.actionType ?? 'move'
  const moved: InventoryItem = {
    ...existing,
    parent: toParentRef(newParent.doc),
    position,
    ...(options.newStatus && { status: options.newStatus }),
    ...(options.arrivalDate && { arrivalDate: options.arrivalDate }),
    updatedAt: now
  }
  const changes = [
    ...createPlacementChangeRecords(
      { parent: formerParent, position: existing.position },
      { parent: newParent.doc, position: moved.position }
    ),
    ...createInventoryChangeRecords([
      { field: 'status', before: existing.status, after: moved.status },
      { field: 'arrivalDate', before: existing.arrivalDate, after: moved.arrivalDate }
    ])
  ]
  moved.actionLog = [
    ...existing.actionLog,
    {
      actionType,
      firnUser: toUserRef(firnUser),
      timestamp: now,
      notes: logComment ?? defaultRelocationNote(actionType, 'item'),
      changes,
      ...(options.execution ? executionReceiptFields(options.execution, now) : {})
    }
  ]

  try {
    const result = await couchDB.updateDocument(moved._id, moved, existing._rev)
    moved._rev = result.rev
  }
  catch (error) {
    try {
      await adjustParentOccupancy(newParent, existing.category, position, -1)
    }
    catch (rollbackError) {
      logRollbackFailure('destination reservation after a failed item write', rollbackError)
    }
    throw error
  }

  try {
    await adjustParentRefOccupancy(existing.parent, existing.position, existing.category, -1)
  }
  catch (error) {
    try {
      await couchDB.updateDocument(existing._id, existing, moved._rev)
    }
    catch (rollbackError) {
      logRollbackFailure('item document after a failed source release', rollbackError)
    }
    try {
      await adjustParentOccupancy(newParent, existing.category, position, -1)
    }
    catch (rollbackError) {
      logRollbackFailure('destination reservation after a failed source release', rollbackError)
    }
    throw error
  }

  return moved
}

/* Reverse a fully committed item move while rolling back a failed batch. */
async function rollbackItemMove(
  before: InventoryItem,
  after: InventoryItem,
  newParent: ResolvedParent
): Promise<void> {
  await adjustParentRefOccupancy(before.parent, before.position, before.category, 1)
  const restored: InventoryItem = {
    ...after,
    parent: before.parent,
    position: before.position,
    status: before.status,
    arrivalDate: before.arrivalDate,
    actionLog: before.actionLog,
    updatedAt: new Date().toISOString()
  }
  const result = await couchDB.updateDocument(restored._id, restored, after._rev)
  restored._rev = result.rev
  await adjustParentOccupancy(newParent, before.category, after.position, -1)
}

/* The document of a newly registered item, stored in a parent or still awaiting placement. */
async function buildItemDocument(
  input: RegisterExpectedItemSchemaInput,
  firnUser: FirnUser,
  placement: { parent: ResolvedParent, position: GridPosition | null } | null
): Promise<Omit<InventoryItem, '_id' | '_rev'>> {
  const now = new Date().toISOString()
  const projectRefsEntries = input.projectIds && input.projectIds.length > 0
    ? (await Promise.all(input.projectIds.map(projectId => ProjectService.buildProjectDocumentRef(projectId))))
        .filter((entry): entry is NonNullable<Awaited<ReturnType<typeof ProjectService.buildProjectDocumentRef>>> => entry !== null)
    : []
  const projectRefs = projectRefsEntries.length > 0
    ? Object.fromEntries(projectRefsEntries.map(({ key, ref }) => [key, ref]))
    : null

  return {
    type: 'inventoryItem',
    schema: 1,
    parent: placement ? toParentRef(placement.parent.doc) : null,
    slug: generateSlug(input.name),
    category: input.category,
    classification: input.classification ?? null,
    name: input.name,
    label: input.label?.trim() || null,
    description: input.description ?? null,
    quantity: input.quantity ?? null,
    unit: input.unit?.trim() || null,
    concentration: input.concentration ?? null,
    concentrationUnit: input.concentrationUnit?.trim() || null,
    temperatureCategory: input.temperatureCategory ?? null,
    temperatureCelsius: normalizeStoredCelsius(input.temperatureCategory, input.temperatureCelsius),
    position: placement?.position ?? null,
    arrivalDate: input.arrivalDate ?? null,
    openingDate: input.openingDate ?? null,
    expiryDate: input.expiryDate ?? null,
    lotNumber: input.lotNumber?.trim() || null,
    barcode: await BarcodeService.resolveBarcodeForCreate('item', input.barcode),
    templateId: input.templateId ?? null,
    notes: input.notes ?? null,
    metadata: input.metadata ?? null,
    projectRefs,
    status: placement ? 'available' : 'awaiting_placement',
    actionLog: [{
      actionType: 'register',
      firnUser: toUserRef(firnUser),
      timestamp: now,
      notes: placement ? `Created in parent "${placement.parent.doc.name}".` : 'Registered as expected, awaiting placement.'
    }],
    activeFlags: [],
    reservations: null,
    createdAt: now,
    updatedAt: now
  }
}

/* Write a new item document and read it back. */
async function writeNewItem(
  document: Omit<InventoryItem, '_id' | '_rev'>,
  documentId = generateCouchDocId('item')
): Promise<InventoryItem> {
  const created = await couchDB.createDocument({ ...document, _id: documentId })
  const item = await ItemService.getItem(created.id)
  if (!item) {
    throw new Error('Failed to load inventory item after creation.')
  }
  return item
}

/*
 * Store unplaced items in one shared parent and make them available: `locate` re-places lost
 * items, `place` stores expected items for the first time. Strict-atomic like moveItem.
 */
async function storeUnplacedItems(
  action: PlacementAction,
  input: LocateItemSchemaInput,
  firnUser: FirnUser,
  execution?: InventoryExecutionContext
): Promise<InventoryItem[]> {
  if (input.arrivalDate && action !== 'place') {
    throw new Error('An arrival date can only be set when placing expected items.')
  }
  const newParent = await resolveItemParent(input.newParentSlug, input.newParentKind)
  const items: InventoryItem[] = []
  for (const slug of input.itemSlug) {
    const item = await ItemService.getItemBySlug(slug)
    if (!item) {
      throw new Error(`Item with identifier "${slug}" not found.`)
    }
    if (!allowedActionsForStatus(item.status).includes(action)) {
      throw new Error(`Action "${action}" is not allowed on item "${slug}" while it is "${item.status}".`)
    }
    assertTargetWritable(item, executionAllowance(execution))
    items.push(item)
  }
  assertBatchCapacityAvailable(newParent, items, executionAllowance(execution))

  const placed: { before: InventoryItem, after: InventoryItem }[] = []
  try {
    for (const item of items) {
      const after = await moveItemOne(
        item,
        newParent,
        items.length === 1 ? input.position ?? null : null,
        firnUser,
        input.logComment,
        {
          actionType: action,
          newStatus: statusFromAction(action) ?? item.status,
          arrivalDate: input.arrivalDate ?? undefined,
          execution
        }
      )
      placed.push({ before: item, after })
    }
  }
  catch (error) {
    for (const { before, after } of [...placed].reverse()) {
      try {
        await rollbackItemMove(before, after, newParent)
      }
      catch (rollbackError) {
        logRollbackFailure(`item ${action}`, rollbackError)
      }
    }
    throw error
  }
  return placed.map(entry => entry.after)
}

/*
 * What a set of items to be stored needs from a parent: the count per category, the one temperature
 * they share (null when none of them has one), the classifications of the items, and parents that
 * are out of the question (e.g. where the items already are).
 */
interface PlacementNeed {
  neededByCategory: Map<string, number>
  requiredTemperature: { category: TemperatureCategory, celsius: number | null } | null
  classifications: Set<NonNullable<InventoryItem['classification']>>
  excludedParentIds: Set<string>
}

/*
 * The equipment and containers that can take all of `need`: active, temperature compatible and with
 * enough unreserved capacity for every category (a container must also be stored in our custody).
 * Classification never excludes a target (moveItem
 * doesn't check it either); a container matching the items' classification is only sorted first.
 */
async function findPlacementTargets(need: PlacementNeed): Promise<ItemMoveTarget[]> {
  const { neededByCategory, requiredTemperature, classifications, excludedParentIds } = need
  const targets = new Map<string, ItemMoveTarget>()
  const equipment = await EquipmentService.getAllEquipment()
  for (const parent of equipment) {
    const temperatureMatches = requiredTemperature == null || temperaturesCompatible(
      requiredTemperature,
      { category: parent.temperatureCategory, celsius: parent.temperatureCelsius }
    )
    // Unbounded without a capacity entry; otherwise what is neither stored nor reserved.
    const freeFor = (category: string) => allocatableCount(parent, category, 'item') ?? Number.POSITIVE_INFINITY
    const fitsCapacity = [...neededByCategory].every(([category, count]) => freeFor(category) >= count)
    if (parent.isActive && temperatureMatches && fitsCapacity && !excludedParentIds.has(parent._id)) {
      const free = parent.itemCapacity && parent.itemCapacity.length > 0
        ? Math.min(...[...neededByCategory.keys()].map(freeFor))
        : null
      targets.set(parent.slug, {
        slug: parent.slug,
        name: parent.name,
        kind: 'equipment',
        free: Number.isFinite(free) ? free : null,
        classification: null,
        temperatureCategory: parent.temperatureCategory,
        temperatureCelsius: parent.temperatureCelsius
      })
    }
  }

  const categories = [...neededByCategory.keys()]
  if (categories.length === 0) {
    return [...targets.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  const candidatesByCategory = new Map<string, Map<string, { doc: Container, free: number }>>()
  for (const category of categories) {
    const result = await couchDB.queryView<[string, string], { free: number }, Container>(
      'firn-inventory',
      'capacity_by_accepted_category',
      {
        key: ['item', category],
        include_docs: true,
        reduce: false
      }
    )
    const candidates = new Map<string, { doc: Container, free: number }>()
    for (const row of result.rows) {
      const container = row.doc
      if (!container || container.type !== 'container' || excludedParentIds.has(container._id)) continue
      // Content can only go into a container that is stored in our custody (assertParentAcceptsChildren).
      if (!isPlacedStatus(container.status)) continue
      if (requiredTemperature != null && !temperaturesCompatible(
        requiredTemperature,
        { category: container.temperatureCategory, celsius: container.temperatureCelsius }
      )) continue
      const free = Math.max(0, (row.value?.free ?? 0) - reservedSlotCount(container, 'item', category))
      if (!candidates.has(container.slug)) {
        candidates.set(container.slug, { doc: container, free })
      }
    }
    candidatesByCategory.set(category, candidates)
  }

  const firstCategory = categories[0]
  const firstCandidates = firstCategory ? candidatesByCategory.get(firstCategory) : undefined
  for (const [slug, candidate] of firstCandidates ?? []) {
    let fits = true
    let minimumFree = Number.POSITIVE_INFINITY
    for (const category of categories) {
      const match = candidatesByCategory.get(category)?.get(slug)
      const needed = neededByCategory.get(category) ?? 0
      if (!match || match.free < needed) {
        fits = false
        break
      }
      minimumFree = Math.min(minimumFree, match.free)
    }
    if (fits) {
      targets.set(slug, {
        slug,
        name: candidate.doc.name,
        kind: 'container',
        free: Number.isFinite(minimumFree) ? minimumFree : 0,
        classification: candidate.doc.classification,
        temperatureCategory: candidate.doc.temperatureCategory,
        temperatureCelsius: candidate.doc.temperatureCelsius
      })
    }
  }

  const preferred = classifications.size === 1 ? [...classifications][0] : null
  const classificationRank = (target: ItemMoveTarget) => preferred != null && target.classification === preferred ? 0 : 1
  return [...targets.values()].sort((a, b) => {
    const ea = resolveEffectiveCelsius(a.temperatureCategory, a.temperatureCelsius)
    const eb = resolveEffectiveCelsius(b.temperatureCategory, b.temperatureCelsius)
    return (classificationRank(a) - classificationRank(b))
      || (ea == null ? -1 : eb == null ? 1 : ea - eb)
      || a.name.localeCompare(b.name)
  })
}

export const ItemService = {
  /* Fetch one item document by CouchDB ID. */
  async getItem(itemDocumentId: string): Promise<InventoryItem | null> {
    const item = await couchDB.getDocument<InventoryItem>(itemDocumentId)
    return isInventoryItem(item) ? item : null
  },

  /* Fetch one item document by stable public slug. */
  async getItemBySlug(slug: string): Promise<InventoryItem | null> {
    return (await queryItemsBySlug(slug))[0] ?? null
  },

  /*
   * Fetch one inventory item by barcode.
   * Barcodes are unique across all inventory types, so the resolved document is
   * type-checked: a code belonging to a container or equipment yields null here
   * rather than a mistyped item.
   */
  async getItemByBarcode(barcode: string): Promise<InventoryItem | null> {
    const hit = await BarcodeService.findDocumentByBarcode(barcode)
    return hit && isInventoryItem(hit.doc) ? hit.doc : null
  },

  /* List direct item children of one equipment or container parent. */
  async getItemsByParent(parentDocumentId: string, parentKind: ItemParentKind): Promise<InventoryItem[]> {
    const parentType = parentKind === 'equipment' ? 'storageEquipment' : 'container'
    const result = await couchDB.queryView<[string, string], null, InventoryItem>(
      'firn-inventory',
      'by_parent',
      { key: [parentType, parentDocumentId], include_docs: true, reduce: false }
    )
    return result.rows
      .map(row => row.doc)
      .filter((doc): doc is InventoryItem => isInventoryItem(doc))
      .sort((a, b) => a.name.localeCompare(b.name))
  },

  /* List every inventory item, sorted by name. */
  async getAllItems(): Promise<InventoryItem[]> {
    const result = await couchDB.queryView<string, null, InventoryItem>(
      'firn-inventory',
      'by_type',
      { key: 'inventoryItem', include_docs: true, reduce: false }
    )
    return result.rows
      .map(row => row.doc)
      .filter((doc): doc is InventoryItem => isInventoryItem(doc))
      .sort((a, b) => a.name.localeCompare(b.name))
  },

  /* List valid equipment/container destinations for one item, excluding its current parent. */
  async getMoveTargetsForItem(itemSlug: string): Promise<ItemMoveTarget[]> {
    return this.getMoveTargetsForItems([itemSlug])
  },

  /*
   * List valid shared destinations for an item batch. Active equipment is unbounded for
   * items; containers must accept every requested category with enough remaining capacity.
   * Classification never excludes a target (moveItem doesn't check it either); containers
   * matching the items' classification are only sorted first.
   */
  async getMoveTargetsForItems(itemSlugs: string[]): Promise<ItemMoveTarget[]> {
    const items: InventoryItem[] = []
    for (const slug of itemSlugs) {
      const item = await this.getItemBySlug(slug)
      if (!item) {
        throw new Error(`Item with identifier "${slug}" not found.`)
      }
      items.push(item)
    }

    const excludedParentIds = new Set(
      items.map(item => item.parent?.id).filter((id): id is string => !!id)
    )
    const neededByCategory = new Map<string, number>()
    for (const item of items) {
      neededByCategory.set(item.category, (neededByCategory.get(item.category) ?? 0) + 1)
    }
    // Group the selected items by their temperature: a shared destination only
    // exists when every explicit temperature is identical (category, and the free
    // numeric too for the `other` bucket). Items with no category fit anywhere.
    const explicitTemperatures = new Map<string, { category: TemperatureCategory, celsius: number | null }>()
    for (const item of items) {
      if (item.temperatureCategory != null) {
        const key = item.temperatureCategory === 'other'
          ? `other:${item.temperatureCelsius ?? ''}`
          : item.temperatureCategory
        explicitTemperatures.set(key, { category: item.temperatureCategory, celsius: item.temperatureCelsius })
      }
    }
    if (explicitTemperatures.size > 1) return []
    const requiredTemperature = [...explicitTemperatures.values()][0] ?? null
    const classifications = new Set(
      items.map(item => item.classification).filter((classification): classification is NonNullable<InventoryItem['classification']> => classification != null)
    )

    return findPlacementTargets({ neededByCategory, requiredTemperature, classifications, excludedParentIds })
  },

  /*
   * List the parents that can take `count` new items with the given type and temperature, for
   * choosing where to register them. Classification only ranks (see findPlacementTargets).
   */
  async getItemPlacementTargets(input: ItemPlacementTargetsSchemaInput): Promise<ItemMoveTarget[]> {
    return findPlacementTargets({
      neededByCategory: new Map([[input.category, input.count]]),
      requiredTemperature: input.temperatureCategory
        ? { category: input.temperatureCategory, celsius: input.temperatureCelsius ?? null }
        : null,
      classifications: new Set(input.classification ? [input.classification] : []),
      excludedParentIds: new Set()
    })
  },

  /* Register an item after reserving its parent's capacity or grid slot. */
  async createItem(input: CreateItemSchemaInput, firnUser: FirnUser): Promise<InventoryItem> {
    const parent = await resolveItemParent(input.parentSlug, input.parentKind)
    assertParentAcceptsChildren(parent)
    const position = await resolveItemPlacement(parent, input.position ?? null, input.category)
    assertTemperatureCompatible({ category: input.temperatureCategory ?? null, celsius: input.temperatureCelsius ?? null }, parent)
    await adjustParentOccupancy(parent, input.category, position, 1)

    try {
      return await writeNewItem(await buildItemDocument(input, firnUser, { parent, position }))
    }
    catch (error) {
      try {
        await adjustParentOccupancy(parent, input.category, position, -1)
      }
      catch (rollbackError) {
        logRollbackFailure('parent reservation after a failed item creation', rollbackError)
      }
      throw error
    }
  },

  /*
   * Register an item that is expected but not received yet. It occupies no storage. A caller that
   * must be able to find the document again after a crash supplies its id.
   */
  async registerExpectedItem(input: RegisterExpectedItemSchemaInput, firnUser: FirnUser, documentId?: string): Promise<InventoryItem> {
    return writeNewItem(await buildItemDocument(input, firnUser, null), documentId)
  },

  /*
   * The slots a batch of `count` items takes in a grid parent, or null when the parent has no grid for
   * this item type. Throws when the start lies outside the grid or there is no room. Shared by
   * createItemBatch and the preview, so what is shown is what is created.
   */
  async findBatchRun(
    parent: ResolvedParent,
    category: ItemType,
    count: number,
    startPosition?: GridPosition | null
  ): Promise<{ positions: GridPosition[], scattered: boolean } | null> {
    const gridEntry = parent.kind === 'container'
      ? parent.doc.capacity?.find(entry => entry.childKind === 'item' && entry.type === category)
      : undefined
    if (parent.kind !== 'container' || gridEntry?.layout !== 'grid') return null
    const dimensions = { rows: gridEntry.rows, columns: gridEntry.columns, levels: gridEntry.levels ?? 1 }
    if (startPosition && !isWithinGrid(startPosition, dimensions)) {
      throw new Error(`Start position (row ${startPosition.row}, column ${startPosition.column}) is outside the grid of "${parent.doc.slug}".`)
    }
    const run = await findGridSlotRun(parent.doc, gridEntry, count, { start: startPosition })
    if (!run) {
      throw new Error(`Grid container "${parent.doc.slug}" has no room for ${count} items${startPosition ? ' from the chosen start position' : ''}.`)
    }
    return run
  },

  /* Where a batch would go, for the preview in the placement picker. No room is a result, not an error. */
  async previewBatchSlots(input: BatchSlotPreviewSchemaInput): Promise<{ positions: GridPosition[], scattered: boolean, hasRoom: boolean } | null> {
    const parent = await resolveItemParent(input.parentSlug, 'container')
    try {
      const run = await ItemService.findBatchRun(parent, input.category, input.count, input.startPosition)
      return run ? { ...run, hasRoom: true } : null
    }
    catch {
      return { positions: [], scattered: false, hasRoom: false }
    }
  },

  /*
   * Register several items in one parent, all or none. On a grid the batch is kept together: its
   * slots are chosen up front as one run (see findGridSlotRun). Items are still written one after
   * another because each write updates the parent's stored counter. Equipment `itemCapacity` is not
   * prechecked (an existing gap in assertBatchCapacityAvailable); a failure there rolls back too.
   */
  async createItemBatch(input: CreateItemBatchSchemaInput, firnUser: FirnUser): Promise<CreateItemBatchResult> {
    const { entries, startPosition, ...shared } = input
    assertUniqueBatchBarcodes(entries)
    const parent = await resolveItemParent(input.parentSlug, input.parentKind)
    assertParentAcceptsChildren(parent)
    assertBatchCapacityAvailable(parent, entries.map(() => ({ category: input.category })))
    assertTemperatureCompatible({ category: input.temperatureCategory ?? null, celsius: input.temperatureCelsius ?? null }, parent)

    let positions: (GridPosition | null)[] = entries.map(() => null)
    let scattered = false
    const run = await ItemService.findBatchRun(parent, input.category, entries.length, startPosition)
    if (run) {
      positions = run.positions
      scattered = run.scattered
    }

    const created: InventoryItem[] = []
    try {
      for (const [index, entry] of entries.entries()) {
        created.push(await ItemService.createItem(
          { ...shared, name: entry.name, barcode: entry.barcode?.trim() || undefined, position: positions[index] },
          firnUser
        ))
      }
    }
    catch (error) {
      await rollBackCreatedItems(created, firnUser)
      throw error
    }
    return { items: created, scattered }
  },

  /* Register several expected items (no parent yet), all or none. */
  async registerExpectedItemBatch(input: RegisterExpectedItemBatchSchemaInput, firnUser: FirnUser): Promise<InventoryItem[]> {
    const { entries, ...shared } = input
    assertUniqueBatchBarcodes(entries)
    const created: InventoryItem[] = []
    try {
      for (const entry of entries) {
        created.push(await ItemService.registerExpectedItem(
          { ...shared, name: entry.name, barcode: entry.barcode?.trim() || undefined },
          firnUser
        ))
      }
    }
    catch (error) {
      await rollBackCreatedItems(created, firnUser)
      throw error
    }
    return created
  },

  /* Update metadata only; moving an item belongs to the dedicated move workflow. */
  async updateItem(updates: UpdateItemSchemaInput, firnUser: FirnUser): Promise<InventoryItem> {
    const existing = await ItemService.getItemBySlug(updates.itemSlug)
    if (!existing) {
      throw new Error(`Item with identifier "${updates.itemSlug}" not found.`)
    }
    // Refuse to edit an item reserved by planned task work; changes must go through the task.
    assertTargetWritable(existing)

    // Resolve the requested temperature (undefined = untouched, null = cleared),
    // normalizing the numeric so it only persists for the `other` category. When it
    // changes, re-validate against the parent's temperature.
    const nextTemperatureCategory = updates.temperatureCategory === undefined
      ? existing.temperatureCategory
      : (updates.temperatureCategory ?? null)
    const nextTemperatureCelsius = normalizeStoredCelsius(
      nextTemperatureCategory,
      updates.temperatureCelsius === undefined ? existing.temperatureCelsius : (updates.temperatureCelsius ?? null)
    )
    const temperatureChanged = nextTemperatureCategory !== existing.temperatureCategory
      || nextTemperatureCelsius !== existing.temperatureCelsius
    if (temperatureChanged && existing.parent) {
      const parentDoc = await ContainerService.resolveParentRef(existing.parent)
      if (parentDoc && !temperaturesCompatible(
        { category: nextTemperatureCategory, celsius: nextTemperatureCelsius },
        { category: parentDoc.temperatureCategory, celsius: parentDoc.temperatureCelsius }
      )) {
        throw new Error(
          `Item temperature (${formatTemperature(nextTemperatureCategory, nextTemperatureCelsius)}) requires a parent with the same temperature. Unset its temperature if it may be stored anywhere.`
        )
      }
    }

    const updated: InventoryItem = {
      ...existing,
      classification: updates.classification === undefined ? existing.classification : updates.classification ?? null,
      name: updates.name ?? existing.name,
      label: updates.label === undefined ? existing.label : (updates.label?.trim() || null),
      description: updates.description === undefined ? existing.description : updates.description ?? null,
      quantity: updates.quantity === undefined ? existing.quantity : updates.quantity ?? null,
      unit: updates.unit === undefined ? existing.unit : (updates.unit?.trim() || null),
      concentration: updates.concentration === undefined ? existing.concentration : updates.concentration ?? null,
      concentrationUnit: updates.concentrationUnit === undefined
        ? existing.concentrationUnit
        : updates.concentrationUnit?.trim() || null,
      temperatureCategory: nextTemperatureCategory,
      temperatureCelsius: nextTemperatureCelsius,
      arrivalDate: updates.arrivalDate === undefined ? existing.arrivalDate : updates.arrivalDate ?? null,
      openingDate: updates.openingDate === undefined ? existing.openingDate : updates.openingDate ?? null,
      expiryDate: updates.expiryDate === undefined ? existing.expiryDate : updates.expiryDate ?? null,
      lotNumber: updates.lotNumber === undefined ? existing.lotNumber : updates.lotNumber?.trim() || null,
      barcode: await BarcodeService.resolveBarcodeForUpdate(updates.barcode, existing.barcode, existing._id, 'item'),
      templateId: updates.templateId === undefined ? existing.templateId : updates.templateId ?? null,
      notes: updates.notes === undefined ? existing.notes : updates.notes ?? null,
      metadata: updates.metadata === undefined ? existing.metadata : updates.metadata ?? null,
      slug: updates.name && updates.name !== existing.name ? generateSlug(updates.name) : existing.slug,
      updatedAt: new Date().toISOString()
    }
    const changelogEntry = createModifyActionLogEntry({
      firnUser,
      timestamp: updated.updatedAt,
      notes: updates.logComment ?? `Modified inventory item "${updated.name}".`,
      trackedFields: [
        { field: 'classification', before: existing.classification, after: updated.classification },
        { field: 'name', before: existing.name, after: updated.name },
        { field: 'slug', before: existing.slug, after: updated.slug },
        { field: 'label', before: existing.label, after: updated.label },
        { field: 'description', before: existing.description, after: updated.description },
        { field: 'quantity', before: existing.quantity, after: updated.quantity },
        { field: 'unit', before: existing.unit, after: updated.unit },
        { field: 'concentration', before: existing.concentration, after: updated.concentration },
        { field: 'concentrationUnit', before: existing.concentrationUnit, after: updated.concentrationUnit },
        { field: 'temperatureCategory', before: existing.temperatureCategory, after: updated.temperatureCategory },
        { field: 'temperatureCelsius', before: existing.temperatureCelsius, after: updated.temperatureCelsius },
        { field: 'arrivalDate', before: existing.arrivalDate, after: updated.arrivalDate },
        { field: 'openingDate', before: existing.openingDate, after: updated.openingDate },
        { field: 'expiryDate', before: existing.expiryDate, after: updated.expiryDate },
        { field: 'lotNumber', before: existing.lotNumber, after: updated.lotNumber },
        { field: 'barcode', before: existing.barcode, after: updated.barcode },
        { field: 'templateId', before: existing.templateId, after: updated.templateId },
        { field: 'notes', before: existing.notes, after: updated.notes },
        { field: 'metadata', before: existing.metadata, after: updated.metadata }
      ]
    })
    updated.actionLog = changelogEntry ? [...existing.actionLog, changelogEntry] : existing.actionLog

    const result = await couchDB.updateDocument(updated._id, updated, existing._rev)
    updated._rev = result.rev
    return updated
  },

  /* Delete items independently and free their former parent capacity afterward. */
  async deleteItem(input: DeleteItemSchemaInput, firnUser?: FirnUser): Promise<DeleteItemResult> {
    const deleted: InventoryItem[] = []
    const failures: { slug: string, error: string }[] = []
    for (const slug of input.itemSlug) {
      try {
        const existing = await ItemService.getItemBySlug(slug)
        if (!existing) {
          throw new Error(`Item with identifier "${slug}" not found.`)
        }
        // Deleting inventory always wins over planned task work: a task hold never blocks a delete.
        await couchDB.deleteDocument(existing._id, existing._rev)
        // Cancel the open task steps that targeted this item.
        await invalidateStepsAfterDelete(existing._id, firnUser ?? null)
        await adjustParentRefOccupancy(existing.parent, existing.position, existing.category, -1)
        deleted.push(existing)
      }
      catch (error) {
        failures.push({ slug, error: error instanceof Error ? error.message : String(error) })
      }
    }
    return { deleted, failures }
  },

  /* Move one or more items to one shared parent, rolling back completed moves on failure. */
  async moveItem(input: MoveItemSchemaInput, firnUser: FirnUser, execution?: InventoryExecutionContext): Promise<InventoryItem[]> {
    const newParent = await resolveItemParent(input.newParentSlug, input.newParentKind)
    const items: InventoryItem[] = []
    for (const slug of input.itemSlug) {
      const item = await ItemService.getItemBySlug(slug)
      if (!item) {
        throw new Error(`Item with identifier "${slug}" not found.`)
      }
      if (!isPlacedStatus(item.status)) {
        throw new Error(`Item "${slug}" cannot be moved because it is "${item.status}" and not stored anywhere.`)
      }
      assertTargetWritable(item, executionAllowance(execution))
      if (item.parent?.id === newParent.doc._id) {
        // Same parent is only meaningful as a re-slot inside a grid: one item, explicit new position.
        const requested = input.position
        const isGridReslot = newParent.kind === 'container'
          && newParent.doc.capacity?.some(entry => entry.layout === 'grid')
          && input.itemSlug.length === 1
          && requested != null
          && !(requested.row === item.position?.row
            && requested.column === item.position?.column
            && (requested.level ?? 1) === (item.position?.level ?? 1))
        if (!isGridReslot) {
          throw new Error(`Item "${slug}" is already stored in the selected parent.`)
        }
      }
      items.push(item)
    }
    assertBatchCapacityAvailable(newParent, items, executionAllowance(execution))

    const moved: { before: InventoryItem, after: InventoryItem }[] = []
    try {
      for (const item of items) {
        const after = await moveItemOne(item, newParent, items.length === 1 ? input.position ?? null : null, firnUser, input.logComment, { execution })
        moved.push({ before: item, after })
      }
    }
    catch (error) {
      for (const { before, after } of [...moved].reverse()) {
        try {
          await rollbackItemMove(before, after, newParent)
        }
        catch (rollbackError) {
          logRollbackFailure('item move', rollbackError)
        }
      }
      throw error
    }
    return moved.map(entry => entry.after)
  },

  /* Return lost items to storage and restore their available status. */
  async locateItem(input: LocateItemSchemaInput, firnUser: FirnUser, execution?: InventoryExecutionContext): Promise<InventoryItem[]> {
    return storeUnplacedItems('locate', input, firnUser, execution)
  },

  /* Store expected items for the first time and make them available. */
  async placeItem(input: LocateItemSchemaInput, firnUser: FirnUser, execution?: InventoryExecutionContext): Promise<InventoryItem[]> {
    return storeUnplacedItems('place', input, firnUser, execution)
  },

  /* Apply non-dedicated lifecycle actions and append an immutable audit entry. */
  async alterItem(input: AlterItemSchemaInput, firnUser: FirnUser, execution?: InventoryExecutionContext): Promise<InventoryItem[]> {
    if (!isAlterAction(input.performedAction)) {
      throw new Error(`Action "${input.performedAction}" must use its dedicated item workflow.`)
    }
    if ((input.performedAction === 'flag' || input.performedAction === 'unflag') && !input.flagKind) {
      throw new Error(`Action "${input.performedAction}" requires a flag kind.`)
    }
    if (requiresLogComment(input.performedAction) && !input.logComment?.trim()) {
      throw new Error(`Action "${input.performedAction}" requires a note naming the recipient.`)
    }

    const items: InventoryItem[] = []
    for (const slug of input.itemSlug) {
      const item = await ItemService.getItemBySlug(slug)
      if (!item) {
        throw new Error(`Item with identifier "${slug}" not found.`)
      }
      if (!allowedActionsForStatus(item.status).includes(input.performedAction)) {
        throw new Error(`Action "${input.performedAction}" is not allowed on item "${slug}" while it is "${item.status}".`)
      }
      // A reserved item may only be checked out by the user who reserved it; anyone
      // else must clear the reservation first, so both users are aware of the contest.
      if (input.performedAction === 'checkout' && item.status === 'reserved') {
        const ownerId = activeReservationOwnerId(item)
        if (ownerId && ownerId !== firnUser._id) {
          const ownerName = await resolveUserDisplayName(ownerId)
          throw new Error(reservationBlockedMessage('inventory_item', item.name, ownerName))
        }
      }
      // Planned task work holds this item: ordinary lifecycle actions must go through the task.
      assertTargetWritable(item, executionAllowance(execution))
      items.push(item)
    }

    const vacating = isVacatingAction(input.performedAction)
    const altered: InventoryItem[] = []
    for (const existing of items) {
      const currentFlags = existing.activeFlags ?? []
      let activeFlags = currentFlags
      if (input.performedAction === 'flag' && input.flagKind) {
        const flag: InventoryActiveFlag = { kind: input.flagKind, comment: input.logComment ?? null }
        activeFlags = currentFlags.some(entry => entry.kind === input.flagKind)
          ? currentFlags.map(entry => entry.kind === input.flagKind ? flag : entry)
          : [...currentFlags, flag]
      }
      else if (input.performedAction === 'unflag' && input.flagKind) {
        activeFlags = currentFlags.filter(entry => entry.kind !== input.flagKind)
      }

      const formerParent = existing.parent
      const formerPosition = existing.position
      const status = statusFromAction(input.performedAction) ?? existing.status
      const updated: InventoryItem = {
        ...existing,
        activeFlags,
        status,
        ...(vacating && { parent: null, position: null }),
        updatedAt: new Date().toISOString()
      }
      const changes = createInventoryChangeRecords([
        { field: 'status', before: existing.status, after: updated.status },
        { field: 'activeFlags', before: currentFlags, after: activeFlags }
      ])
      updated.actionLog = [
        ...existing.actionLog,
        {
          actionType: input.performedAction,
          firnUser: toUserRef(firnUser),
          timestamp: updated.updatedAt,
          notes: buildAlterActionNotes('inventory_item', input.performedAction, existing.name, input.logComment, input.flagKind),
          flag: input.performedAction === 'flag' || input.performedAction === 'unflag'
            ? input.flagKind ?? undefined
            : undefined,
          changes: changes.length > 0 ? changes : undefined,
          ...(execution ? executionReceiptFields(execution, updated.updatedAt) : {})
        }
      ]

      const result = await couchDB.updateDocument(updated._id, updated, existing._rev)
      updated._rev = result.rev
      if (vacating) {
        await adjustParentRefOccupancy(formerParent, formerPosition, existing.category, -1)
      }
      altered.push(updated)
    }
    return altered
  },

  /* Link one external LIMS project to an item. */
  async addProjectRef(slug: string, projectId: string): Promise<InventoryItem | null> {
    const item = await ItemService.getItemBySlug(slug)
    if (!item) return null
    const built = await ProjectService.buildProjectDocumentRef(projectId)
    if (!built) return null
    const projectRefs = item.projectRefs ?? {}
    if (projectRefs[built.key]) return item

    const updated: InventoryItem = {
      ...item,
      projectRefs: { ...projectRefs, [built.key]: built.ref },
      updatedAt: new Date().toISOString()
    }
    const result = await couchDB.updateDocument(updated._id, updated, item._rev)
    updated._rev = result.rev
    return updated
  },

  /* Remove one external LIMS project link from an item. */
  async removeProjectRef(slug: string, projectId: string): Promise<InventoryItem | null> {
    const item = await ItemService.getItemBySlug(slug)
    if (!item || !item.projectRefs || !(projectId in item.projectRefs)) return item

    const { [projectId]: _removed, ...remaining } = item.projectRefs
    const updated: InventoryItem = {
      ...item,
      projectRefs: Object.keys(remaining).length > 0 ? remaining : null,
      updatedAt: new Date().toISOString()
    }
    const result = await couchDB.updateDocument(updated._id, updated, item._rev)
    updated._rev = result.rev
    return updated
  },

  /* Convert one stored item into the client-safe display projection. */
  convertToDisplayItem(
    item: InventoryItem,
    parent: StorageEquipment | Container | null,
    recentActionLog: DisplayInventoryActionLogEntry[]
  ): DisplayInventoryItem {
    const projectRefs: SerializedEntityRef[] = item.projectRefs
      ? Object.values(item.projectRefs)
          .flatMap(ref => Array.isArray(ref) ? ref : [ref])
          .filter((ref): ref is typeof ref & { slug: string } => ref.db === 'projects' && typeof ref.slug === 'string')
          .map(ref => ({ slug: ref.slug, name: ref.name ?? ref.slug, kind: 'project' as const }))
      : []
    return {
      slug: item.slug,
      category: item.category,
      classification: item.classification,
      name: item.name,
      label: item.label,
      description: item.description,
      quantity: item.quantity,
      unit: item.unit,
      concentration: item.concentration,
      concentrationUnit: item.concentrationUnit,
      temperatureCategory: item.temperatureCategory,
      temperatureCelsius: item.temperatureCelsius,
      position: item.position,
      arrivalDate: item.arrivalDate,
      openingDate: item.openingDate,
      expiryDate: item.expiryDate,
      lotNumber: item.lotNumber,
      barcode: item.barcode,
      templateId: item.templateId,
      notes: item.notes,
      metadata: item.metadata,
      projectRefs: projectRefs.length > 0 ? projectRefs : null,
      status: item.status,
      activeFlags: item.activeFlags,
      parentRef: parent
        ? {
            slug: parent.slug,
            name: parent.name,
            kind: parent.type === 'storageEquipment' ? 'equipment' : 'container'
          }
        : null,
      recentActionLog,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt
    }
  },

  /* Batch-convert items while resolving distinct parents and recent action-log users. */
  async convertMultipleToDisplayItems(items: InventoryItem[]): Promise<DisplayInventoryItem[]> {
    if (items.length === 0) return []
    const parentIds = [...new Set(
      items.map(item => item.parent?.id).filter((id): id is string => id !== undefined)
    )]
    const documents = await couchDB.getDocumentsByIds<StorageEquipment | Container>(parentIds)
    const parents = new Map<string, StorageEquipment | Container>()
    for (const document of documents) {
      if (document && (document.type === 'storageEquipment' || document.type === 'container')) {
        parents.set(document._id, document)
      }
    }
    return Promise.all(items.map(async (item) => {
      const parent = item.parent ? parents.get(item.parent.id) ?? null : null
      if (item.parent && !parent) {
        throw new Error(`Parent for item "${item.slug}" (ID: ${item.parent.id}) could not be resolved.`)
      }
      return ItemService.convertToDisplayItem(
        item,
        parent,
        await resolveActionLogUsers(item.actionLog.slice(-RECENT_LOG_ENTRIES))
      )
    }))
  },

  /* Retrieve the full enriched action history for one item. */
  async getItemActionLog(slug: string): Promise<DisplayInventoryActionLogEntry[]> {
    const item = await ItemService.getItemBySlug(slug)
    if (!item) {
      throw new Error(`Item with identifier "${slug}" not found.`)
    }
    return resolveActionLogUsers(item.actionLog)
  },

  /* Resolve an item's stored project references into detailed display data. */
  async getItemProjectRefs(slug: string): Promise<InventoryProjectRef[]> {
    const item = await ItemService.getItemBySlug(slug)
    if (!item) {
      throw new Error(`Item with identifier "${slug}" not found.`)
    }
    return ProjectService.resolveInventoryProjectRefs(item.projectRefs)
  },

  /*
   * Items that could be marked expired, decided here so clients restate no rule:
   *  - past their explicit expiry date (before today), or
   *  - linked to at least one project and every linked project closed for `closedForDays` or more.
   * Only items whose status allows `mark_expired` qualify; items held by activated task work are
   * counted but not listed, since altering them is refused. An item matching both rules appears
   * once, under `pastExpiry`, with both reasons. A project not known as closed (open, unknown or
   * without a close date) disqualifies the item.
   */
  async getExpiryCandidates(closedForDays: number): Promise<ExpiryCandidates> {
    const today = DateTime.now().startOf('day')
    const cutoff = today.minus({ days: closedForDays })

    const expirable = (await ItemService.getAllItems())
      .filter(item => allowedActionsForStatus(item.status).includes('mark_expired'))
    const projectIdsByItem = new Map(expirable.map(item => [item.slug, Object.keys(item.projectRefs ?? {})]))
    const closeDates = await ProjectService.getCloseDates([...projectIdsByItem.values()].flat())

    const closedSince = (projectIds: string[]): DateTime | null => {
      if (projectIds.length === 0) return null
      let latest: DateTime | null = null
      for (const id of projectIds) {
        const raw = closeDates.get(id)
        const date = raw ? DateTime.fromISO(raw).startOf('day') : null
        if (!date?.isValid || date > cutoff) return null
        if (!latest || date > latest) latest = date
      }
      return latest
    }

    const selected: { item: InventoryItem, reasons: ExpiryCandidate['reasons'], closedSince: string | null }[] = []
    for (const item of expirable) {
      const expiry = item.expiryDate ? DateTime.fromISO(item.expiryDate).startOf('day') : null
      const pastExpiry = !!expiry?.isValid && expiry < today
      const closed = closedSince(projectIdsByItem.get(item.slug) ?? [])
      if (!pastExpiry && !closed) continue
      selected.push({
        item,
        reasons: [...(pastExpiry ? ['past_expiry_date' as const] : []), ...(closed ? ['projects_closed' as const] : [])],
        closedSince: closed?.toFormat('yyyy-MM-dd') ?? null
      })
    }

    const free = selected.filter(entry => !liveTargetHold(entry.item))
    const displays = new Map(
      (await ItemService.convertMultipleToDisplayItems(free.map(entry => entry.item))).map(display => [display.slug, display])
    )
    const candidates = free.flatMap(({ item, reasons, closedSince }) => {
      const display = displays.get(item.slug)
      return display ? [{ item: display, reasons, closedSince }] : []
    })
    return {
      pastExpiry: candidates.filter(candidate => candidate.reasons.includes('past_expiry_date')),
      projectsClosed: candidates.filter(candidate => !candidate.reasons.includes('past_expiry_date')),
      heldCount: selected.length - free.length
    }
  }
}
