import { z } from 'zod'

/* Canonical action categories used for handling/audit workflows and embedded logs. */
export const inventoryActionSchema = z.enum([
  'checkout', // Remove from storage for temporary use
  'return', // Put back in storage
  'move', // Relocate to a different parent/position
  'mark_expired', // Mark as expired (e.g. reagent shelf life)
  'dispose', // Discard permanently
  'post_missing', // Mark as missing (lost, misplaced etc.)
  'reserve', // Reserve for future use
  'unreserve', // Release reservation
  'register', // Initial registration in inventory
  'modify', // Properties changed (label, description, etc.)
  'locate', // Re-place a lost item into a parent (lost -> available)
  'flag', // Flag for attention (low quantity, issue)
  'unflag', // Remove a flag category
  'note', // Observation/comment (informational only)
  'place', // Store an expected object for the first time (awaiting_placement -> available)
  'consign' // Send out of custody to a recipient, without destroying it
])

/* Canonical action categories used for handling/audit workflows and embedded logs. */
export const inventoryFlagSchema = z.enum([
  'success',
  'warning',
  'error',
  'info'
])

/* Canonical action categories used for handling/audit workflows and embedded logs. */
export const inventoryStatusSchema = z.enum([
  'available',
  'in_use',
  'reserved',
  'expired',
  'disposed',
  'lost',
  'awaiting_placement', // Expected (ordered or planned) and not yet stored
  'consigned' // Left our custody; handed to its owner or another recipient
])

/* Canonical classification categories used for inventory items. */
export const inventoryClassificationSchema = z.enum([
  'Sample',
  'Reagent',
  'Control',
  'Library',
  'Consumable',
  'Equipment',
  'Other'
])

export type InventoryActionType = z.infer<typeof inventoryActionSchema>
export type InventoryClassificationType = z.infer<typeof inventoryClassificationSchema>
export type InventoryFlagType = z.infer<typeof inventoryFlagSchema>
export type InventoryStatusType = z.infer<typeof inventoryStatusSchema>

/*
 * Actions that vacate a container's physical slot: they free the source parent's
 * capacity/occupancy and unplace the container (parent -> null). Used by alterContainer.
 */
export const VACATING_ACTIONS: readonly InventoryActionType[] = ['dispose', 'post_missing', 'consign']

/*
 * Actions with a dedicated workflow that must NOT be routed through alterContainer:
 *   - register / modify: their own create/update endpoints.
 *   - move: the dedicated move endpoint (parent capacity reservation).
 *   - locate / place: the dedicated endpoints storing an unplaced object; need a destination.
 */
const DEDICATED_ACTIONS: readonly InventoryActionType[] = ['register', 'modify', 'move', 'locate', 'place']

/*
 * Status-driven action state machine — the single source of truth for which actions may be
 * applied to a container given its current status. Shared by the server (authoritative
 * validation in alterContainer/locateContainer) and the client (UI gating in the dialogs).
 *
 * `locate` is included for `lost` and `place` for `awaiting_placement` (their own dialog
 * handles the destination). `dispose` and `consign` transition to the terminal `disposed`
 * and `consigned` statuses, which only permit `note`. `dispose` is also allowed from `lost`, to
 * give up on an object that will certainly not reappear; `consign` is not, since a lost object
 * is not in our hands.
 *
 * `reserved` permits `checkout`, but only for the user who holds the reservation: the
 * matrix cannot express that per-user rule (it has no user context), so the ownership
 * guard lives in the write services (alterItem/alterContainer) and is mirrored in the
 * barcode-scan resolver. Anyone may `unreserve` to clear a forgotten reservation.
 */
export const STATUS_ACTION_MATRIX: Record<InventoryStatusType, readonly InventoryActionType[]> = {
  available: ['checkout', 'reserve', 'dispose', 'consign', 'post_missing', 'mark_expired', 'flag', 'unflag', 'note'],
  in_use: ['return', 'dispose', 'consign', 'post_missing', 'mark_expired', 'flag', 'unflag', 'note'],
  reserved: ['checkout', 'unreserve', 'dispose', 'post_missing', 'flag', 'unflag', 'note'],
  expired: ['dispose', 'consign', 'post_missing', 'flag', 'unflag', 'note'],
  lost: ['locate', 'dispose', 'flag', 'unflag', 'note'],
  disposed: ['note'],
  awaiting_placement: ['place', 'flag', 'unflag', 'note'],
  consigned: ['note']
}

/* Actions permitted for a container in the given status. */
export function allowedActionsForStatus(status: InventoryStatusType): readonly InventoryActionType[] {
  return STATUS_ACTION_MATRIX[status] ?? []
}

/* Whether an action is a lifecycle action handled by alterContainer (not a dedicated workflow). */
export function isAlterAction(action: InventoryActionType): boolean {
  return !DEDICATED_ACTIONS.includes(action)
}

/* Whether an action vacates the container's physical slot (frees the parent, unplaces it). */
export function isVacatingAction(action: InventoryActionType): boolean {
  return VACATING_ACTIONS.includes(action)
}

/* The status an action leaves its object in; null when the action does not change it. */
export function statusFromAction(action: InventoryActionType): InventoryStatusType | null {
  return STATUS_AFTER_ACTION[action] ?? null
}

const STATUS_AFTER_ACTION: Partial<Record<InventoryActionType, InventoryStatusType>> = {
  register: 'available',
  checkout: 'in_use',
  return: 'available',
  reserve: 'reserved',
  unreserve: 'available',
  mark_expired: 'expired',
  dispose: 'disposed',
  post_missing: 'lost',
  locate: 'available',
  place: 'available',
  consign: 'consigned'
}

/* Statuses of objects that are not stored in our custody, so there is nowhere to move them from. */
const UNPLACED_STATUSES: readonly InventoryStatusType[] = ['lost', 'disposed', 'awaiting_placement', 'consigned']

/* Whether an object in this status is stored somewhere and can be moved. */
export function isPlacedStatus(status: InventoryStatusType): boolean {
  return !UNPLACED_STATUSES.includes(status)
}

/* Actions that put their target somewhere, so they need a destination. */
export type RelocatingAction = Extract<InventoryActionType, 'move' | 'locate' | 'place'>

export function isRelocatingAction(action: InventoryActionType): action is RelocatingAction {
  return action === 'move' || action === 'locate' || action === 'place'
}

/* The actions storing an object that is currently not stored anywhere. */
export type PlacementAction = Extract<InventoryActionType, 'locate' | 'place'>

/* How an object in this status gets (back) into storage; null when it cannot or already is. */
export function placementActionFor(status: InventoryStatusType): PlacementAction | null {
  if (status === 'lost') return 'locate'
  if (status === 'awaiting_placement') return 'place'
  return null
}

/* Actions that are only accepted with a note: a consignment must name its recipient. */
export function requiresLogComment(action: InventoryActionType): boolean {
  return action === 'consign'
}

/*
 * Whether a content may leave with its consigned container. It must be consignable itself, and it
 * must be inside: a checked-out object is still registered in the container but is not in it.
 */
export function canLeaveWithContainer(status: InventoryStatusType): boolean {
  return status !== 'in_use' && allowedActionsForStatus(status).includes('consign')
}

/*
 * Whether an action can be applied to an object in a status. `move` is a dedicated workflow that
 * appears in no row of the status/action matrix, so it is judged by whether the object is stored.
 */
export function isActionAllowed(action: InventoryActionType, status: InventoryStatusType): boolean {
  return action === 'move' ? isPlacedStatus(status) : allowedActionsForStatus(status).includes(action)
}
