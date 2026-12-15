// Pure mapping helpers for the Plate Juggler → Firn migration. No I/O, so they are unit-testable.
import type { InventoryActionType, InventoryStatusType } from '../../schemas/inventory/metadata.ts'

/** Marker stored in `metadata.import` of every imported item; `--force` finds unparented plates with it. */
export const IMPORT_SOURCE = 'plate_juggler'

export interface RackRow {
  rack_id: number
  rack_name: string
  rack_description: string
  cols: number
  rows: number
  slots: number
}

/** "first.last@x" → { given: "First", family: "Last" }; further dotted parts join the family name. */
export function deriveNames(email: string): { given: string, family: string } {
  const local = email.split('@')[0] ?? ''
  const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)
  const [first, ...rest] = local.split('.').filter(Boolean)
  const given = cap(first ?? local) || 'Unknown'
  const family = rest.map(cap).join(' ') || 'Unknown'
  return { given, family }
}

/** "P1234P2" → project "P1234". Anything else (annotated names, "P18155_201") is not a project plate. */
export function parsePlateName(plateId: string): { projectId: string } | null {
  const m = /^P(\d+)P\d+$/.exec(plateId)
  return m ? { projectId: `P${m[1]}` } : null
}

/**
 * Project ids guessed from a plate name that does not follow the strict scheme: every "P" followed by 3 to 5
 * digits (and no further digit), e.g. "P37653P1_Batch1" → P37653, "P34853, L.Eidsmo_25_02" → P34853. There is
 * deliberately no check on what precedes the "P", so "PP29826P1" still yields P29826. False positives are
 * accepted: a wrong link is easier to remove by hand than a missing one is to add.
 */
export function guessProjectIds(plateId: string): string[] {
  return [...new Set([...plateId.matchAll(/P(\d{3,5})(?!\d)/g)].map(m => `P${m[1]}`))]
}

/** Old position code "R0003X03Y05" → rack_id 3, col 3, row 5. The empty string means "no position". */
export function parseLogPosition(position: string): { rackId: number, col: number, row: number } | null {
  const m = /^R(\d+)X(\d+)Y(\d+)$/.exec(position)
  if (!m) return null
  return { rackId: Number(m[1]), col: Number(m[2]), row: Number(m[3]) }
}

export type PlannedStatus = Extract<InventoryStatusType, 'available' | 'in_use' | 'disposed' | 'consigned' | 'lost'>

const STATUS_MAP: Record<string, PlannedStatus> = {
  checked_in: 'available',
  checked_out: 'in_use',
  destroyed: 'disposed',
  returned: 'consigned'
}

export function mapStatus(status: string): PlannedStatus {
  const mapped = STATUS_MAP[status]
  if (!mapped) throw new Error(`Unknown plate status "${status}"`)
  return mapped
}

/** The last log action a plate in that old status would normally show; used for consistency warnings. */
export const EXPECTED_LAST_ACTIONS: Record<string, string[]> = {
  checked_in: ['add', 'check_in'],
  checked_out: ['check_out'],
  destroyed: ['destroy'],
  returned: ['return']
}

const LOG_ACTION_MAP: Record<string, InventoryActionType> = {
  add: 'register',
  check_out: 'checkout',
  checked_out: 'checkout', // one stray legacy entry
  check_in: 'return',
  destroy: 'dispose',
  return: 'consign'
}

export function mapLogAction(action: string): InventoryActionType {
  return LOG_ACTION_MAP[action] ?? 'note'
}

export function unixToIso(seconds: number): string {
  return new Date(seconds * 1000).toISOString()
}

export type RackLayout
  = | { kind: 'boxGrid', rows: number, columns: number, boxCapacity: number } // A racks: grid of boxes
    | { kind: 'plateGrid', rows: number, columns: number } // B/C racks: grid of plates
    | { kind: 'count', capacity: number } // D1: a handful of plates, no positions

/**
 * A single cell with several slots cannot be a grid → count capacity.
 * Several cells with several slots per cell → each cell is a box holding `slots` plates.
 * One slot per cell → plates sit directly in the rack grid.
 */
export function rackLayout(rack: Pick<RackRow, 'cols' | 'rows' | 'slots'>): RackLayout {
  if (rack.cols * rack.rows === 1) return { kind: 'count', capacity: Math.max(rack.slots, 1) }
  if (rack.slots > 1) return { kind: 'boxGrid', rows: rack.rows, columns: rack.cols, boxCapacity: rack.slots }
  return { kind: 'plateGrid', rows: rack.rows, columns: rack.cols }
}
