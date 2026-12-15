// Turns the parsed dump into an in-memory import plan. Pure: no database access.
// All placement decisions (cells, boxes, fallbacks for checked-out plates) are made here so they can be
// reported before anything is written.
import type { Table } from './parse-dump.ts'
import {
  EXPECTED_LAST_ACTIONS,
  deriveNames,
  mapLogAction,
  mapStatus,
  parseLogPosition,
  guessProjectIds,
  parsePlateName,
  rackLayout,
  unixToIso,
  type PlannedStatus,
  type RackLayout
} from './mapping.ts'

export interface PlannedUser {
  email: string
  given: string
  family: string
  isAdmin: boolean
}

export interface PlannedRack {
  oldId: number
  name: string
  description: string | null
  layout: RackLayout
}

export interface PlannedBox {
  rackOldId: number
  row: number
  column: number
  name: string
}

export interface PlannedLogEntry {
  actionType: string
  userEmail: string
  timestamp: string
  notes: string
}

export interface PlannedPlate {
  plateId: string
  status: PlannedStatus
  /** null for disposed / consigned plates (they leave the freezer). */
  placement: { rackOldId: number, row: number, column: number } | null
  barcode: string | null
  /** LIMS project of a strict `P1234P2` name; its absence from the projects DB aborts the import. */
  projectId: string | null
  /** Projects guessed from a non-strict name; unknown ones are dropped with a warning. */
  guessedProjectIds: string[]
  log: PlannedLogEntry[]
  /** Set when the plate is imported as `lost` although the dump says otherwise; goes into the log. */
  lostReason: string | null
}

export interface ImportPlan {
  storage: { name: string, description: string | null, location: string, tempCelsius: number }
  users: PlannedUser[]
  racks: PlannedRack[]
  boxes: PlannedBox[]
  plates: PlannedPlate[]
  /** Problems that make the dump unimportable. */
  errors: string[]
  /** Things worth a look but not blocking. */
  warnings: string[]
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

export function buildPlan(tables: Table[]): ImportPlan {
  const get = (name: string) => {
    const t = tables.find(x => x.name === name)
    if (!t) throw new Error(`Dump has no table "${name}"${name === 'users' ? ' (export the users table together with the others; it provides the e-mail addresses and the admin flag)' : ''}`)
    return t.rows
  }
  const errors: string[] = []
  const warnings: string[] = []

  const storageRows = get('storage')
  if (storageRows.length !== 1) errors.push(`Expected exactly 1 storage row, found ${storageRows.length}`)
  const s = storageRows[0]
  const storage = {
    name: str(s?.storage_name),
    description: str(s?.storage_description) || null,
    location: str(s?.storage_location),
    tempCelsius: Number(s?.storage_temp ?? -80)
  }

  const users: PlannedUser[] = get('users').map((u) => {
    const email = str(u.user_email).trim().toLowerCase()
    return { email, ...deriveNames(email), isAdmin: u.user_auth === 3 }
  })
  const userEmails = new Set(users.map(u => u.email))

  const racks: PlannedRack[] = get('racks').map(r => ({
    oldId: Number(r.rack_id),
    name: str(r.rack_name).trim(),
    description: str(r.rack_description).trim() || null,
    layout: rackLayout({ cols: Number(r.cols), rows: Number(r.rows), slots: Number(r.slots) })
  }))
  const rackById = new Map(racks.map(r => [r.oldId, r]))

  // ---- occupancy bookkeeping, shared by checked_in and the checked_out fallback ----
  const plateCells = new Map<string, string>() // `${rack}:${row}:${col}` → plateId, plate grids
  const boxLoad = new Map<string, number>() // same key, box grids → plates in that box
  const countLoad = new Map<number, number>() // count racks
  const cellKey = (rack: number, row: number, col: number) => `${rack}:${row}:${col}`

  const inBounds = (rack: PlannedRack, row: number, col: number) =>
    rack.layout.kind === 'count'
    || (row >= 1 && col >= 1 && row <= rack.layout.rows && col <= rack.layout.columns)

  const hasRoom = (rack: PlannedRack, row: number, col: number): boolean => {
    if (!inBounds(rack, row, col)) return false
    const l = rack.layout
    if (l.kind === 'plateGrid') return !plateCells.has(cellKey(rack.oldId, row, col))
    if (l.kind === 'boxGrid') return (boxLoad.get(cellKey(rack.oldId, row, col)) ?? 0) < l.boxCapacity
    return (countLoad.get(rack.oldId) ?? 0) < l.capacity
  }

  const occupy = (rack: PlannedRack, row: number, col: number, plateId: string) => {
    const l = rack.layout
    const k = cellKey(rack.oldId, row, col)
    if (l.kind === 'plateGrid') plateCells.set(k, plateId)
    else if (l.kind === 'boxGrid') boxLoad.set(k, (boxLoad.get(k) ?? 0) + 1)
    else countLoad.set(rack.oldId, (countLoad.get(rack.oldId) ?? 0) + 1)
  }

  // ---- plates ----
  const platesRaw = get('plates')
  const plates: PlannedPlate[] = []
  const barcodes = new Map<string, string>() // lower-cased barcode → plateId

  type RawLogEntry = { timestamp: number, user: string, action: string, position: string, message: string }
  const toPlate = (p: (typeof platesRaw)[number]): { plate: PlannedPlate, rawLog: RawLogEntry[] } => {
    const plateId = str(p.plate_id)
    let status = mapStatus(str(p.status))
    const parsedName = parsePlateName(plateId)
    let rawLog: RawLogEntry[]
    try {
      rawLog = JSON.parse(str(p.log))
      if (!Array.isArray(rawLog)) throw new Error('not an array')
    }
    catch {
      errors.push(`Plate "${plateId}": log is not valid JSON`)
      rawLog = []
    }
    const log: PlannedLogEntry[] = rawLog.map((e) => {
      const email = str(e.user).trim().toLowerCase()
      if (!userEmails.has(email)) errors.push(`Plate "${plateId}": log user ${email} is not in the users table`)
      return {
        actionType: mapLogAction(e.action),
        userEmail: email,
        timestamp: unixToIso(Number(e.timestamp)),
        notes: [str(e.message), e.position ? `(old position ${e.position})` : ''].filter(Boolean).join(' ')
      }
    })
    const last = rawLog[rawLog.length - 1]?.action
    if (status !== 'lost' && last && !EXPECTED_LAST_ACTIONS[str(p.status)]?.includes(last)) {
      warnings.push(`Plate "${plateId}" is ${p.status} but its last log action is "${last}" (status from the table wins)`)
    }
    // Destroyed according to the table, but nobody ever logged a destruction: its fate is unknown.
    let lostReason: string | null = null
    if (status === 'disposed' && !rawLog.some(e => e.action === 'destroy')) {
      status = 'lost'
      warnings.push(`Plate "${plateId}" imported as lost: no destroy entry in its log`)
      lostReason = 'Marked as destroyed in Plate Juggler, but its log has no destroy entry; whether it still exists is unknown.'
    }
    const guessedProjectIds = parsedName ? [] : guessProjectIds(plateId)
    if (guessedProjectIds.length > 1) {
      warnings.push(`Plate "${plateId}": several project ids guessed from the name (${guessedProjectIds.join(', ')})`)
    }
    const barcode = parsedName ? plateId : null
    if (barcode) {
      const lower = barcode.toLowerCase()
      const clash = barcodes.get(lower)
      if (clash) errors.push(`Barcode clash (case-insensitive): "${plateId}" and "${clash}"`)
      barcodes.set(lower, plateId)
    }
    return { plate: { plateId, status, placement: null, barcode, projectId: parsedName?.projectId ?? null, guessedProjectIds, log, lostReason }, rawLog }
  }

  const planned = platesRaw.map(p => ({ raw: p, ...toPlate(p) }))

  // 1. checked_in: the dump's position is authoritative.
  for (const { raw, plate } of planned.filter(x => x.plate.status === 'available')) {
    const rack = rackById.get(Number(raw.rack_id))
    const row = Number(raw.row)
    const col = Number(raw.col)
    if (!rack) {
      errors.push(`Plate "${plate.plateId}" is checked in but rack_id ${raw.rack_id} does not exist`)
    }
    else if (!hasRoom(rack, row, col)) {
      errors.push(
        `Plate "${plate.plateId}": position row ${row} col ${col} in rack ${rack.name} is out of bounds, or full`
      )
    }
    else {
      occupy(rack, row, col, plate.plateId)
      plate.placement = { rackOldId: rack.oldId, row, column: col }
    }
  }

  // 2. checked_out: back to the last logged position. If that cell is gone or has been reoccupied, nobody has
  //    seen the plate for a long time: it is imported as lost (reported).
  for (const { plate, rawLog } of planned.filter(x => x.plate.status === 'in_use')) {
    const lastPos = [...rawLog]
      .reverse()
      .map(e => parseLogPosition(e.position))
      .find(Boolean)
    const rack = lastPos ? rackById.get(lastPos.rackId) : undefined
    if (rack && lastPos && hasRoom(rack, lastPos.row, lastPos.col)) {
      occupy(rack, lastPos.row, lastPos.col, plate.plateId)
      plate.placement = { rackOldId: rack.oldId, row: lastPos.row, column: lastPos.col }
      continue
    }
    plate.status = 'lost'
    plate.lostReason = lastPos
      ? `Checked out in Plate Juggler; its last cell (rack ${rack?.name ?? lastPos.rackId} row ${lastPos.row} col ${lastPos.col}) has been reoccupied since, so it was probably never returned.`
      : 'Checked out in Plate Juggler without any logged position; whether it still exists is unknown.'
    warnings.push(`Plate "${plate.plateId}" imported as lost: ${plate.lostReason}`)
  }

  plates.push(...planned.map(x => x.plate))

  // ---- boxes: one per occupied cell of a box grid ----
  const boxes: PlannedBox[] = []
  for (const rack of racks) {
    if (rack.layout.kind !== 'boxGrid') continue
    for (const k of boxLoad.keys()) {
      const [rid, row, column] = k.split(':').map(Number) as [number, number, number]
      if (rid === rack.oldId) boxes.push({ rackOldId: rid, row, column, name: `${rack.name} R${row}C${column}` })
    }
  }
  boxes.sort((a, b) => a.rackOldId - b.rackOldId || a.row - b.row || a.column - b.column)

  const duplicateRackNames = racks.filter((r, i) => racks.findIndex(x => x.name === r.name) !== i)
  for (const r of duplicateRackNames) errors.push(`Duplicate rack name "${r.name}"`)

  return { storage, users, racks, boxes, plates, errors, warnings }
}
