#!/usr/bin/env node
// Migrates a Plate Juggler (genomics_plates) SQL dump into Firn.
//
//   pnpm db:migrate-plates <dump.sql> [--dry-run] [--force --yes] [--as <email>]
//                          [--allow-missing-projects] [--no-logs]
//
// See docs/data-migration.md. The mapping decisions live in mapping.ts and plan.ts (pure); this file
// is the only one that touches the database.
import 'dotenv/config'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { couchDB } from '../../server/database/couchdb'
import { UserService } from '../../server/crud/users.server'
import { RoomService } from '../../server/crud/inventory/rooms.server'
import { EquipmentService } from '../../server/crud/inventory/equipment.server'
import { ContainerService } from '../../server/crud/inventory/containers.server'
import { ItemService } from '../../server/crud/inventory/items.server'
import { toUserRef } from '../../server/crud/inventory/relations.server'
import { PROJECTS_DB_NAME } from '../../server/crud/projects.server'
import type { FirnUser } from '../../types/auth'
import type { Container, InventoryActionLogEntry, InventoryItem, Room, StorageEquipment } from '../../types/inventory'
import type { CreateItemSchemaInput } from '../../schemas/inventory/items'
import type { ContainerCapacity } from '../../schemas/inventory/container'
import { parseDump } from './parse-dump.ts'
import { IMPORT_SOURCE, type RackLayout } from './mapping.ts'
import { buildPlan, type ImportPlan, type PlannedPlate } from './plan.ts'

export interface MigrationOptions {
  dumpPath: string
  dryRun?: boolean
  force?: boolean
  /** Required together with `force` when something would actually be deleted. */
  yes?: boolean
  /** E-mail of the user recorded as actor for service calls; defaults to the first imported admin. */
  actingEmail?: string
  /** Rehearsal mode: unresolved LIMS projects become warnings instead of aborting. */
  allowMissingProjects?: boolean
  /** Import the old audit logs (default true). */
  logs?: boolean
  /** Which of the given LIMS project ids exist. Defaults to a query of the projects database; tests inject a stub. */
  findProjects?: (ids: string[]) => Promise<Set<string>>
  log?: (message: string) => void
}

export interface MigrationReport {
  dryRun: boolean
  users: { created: number, existing: number }
  racks: number
  boxes: number
  plates: Record<string, number>
  warnings: string[]
  counterMismatches: string[]
}

type Marked = { metadata?: { import?: { source?: string } } | null }
const isImported = (doc: unknown) => (doc as Marked)?.metadata?.import?.source === IMPORT_SOURCE

const BUILDINGS: Record<string, 'Alfa' | 'Beta' | 'Gamma' | 'Delta'> = { A: 'Alfa', B: 'Beta', C: 'Gamma', D: 'Delta' }

function rackCapacity(layout: RackLayout): ContainerCapacity[] {
  switch (layout.kind) {
    case 'boxGrid':
      return [{ layout: 'grid', childKind: 'container', type: 'Box', rows: layout.rows, columns: layout.columns, levels: 1 }]
    case 'plateGrid':
      return [{ layout: 'grid', childKind: 'item', type: 'plate', rows: layout.rows, columns: layout.columns, levels: 1 }]
    case 'count':
      return [{ layout: 'count', childKind: 'item', type: 'plate', capacity: layout.capacity }]
  }
}

/* ---------------------------------------------------------------- preflight */

async function findProjectsInDatabase(ids: string[]): Promise<Set<string>> {
  const projectsDB = couchDB.withDatabase(PROJECTS_DB_NAME)
  if (!(await projectsDB.testConnection())) {
    throw new Error(`Projects database "${PROJECTS_DB_NAME}" is unreachable (VPN?). Nothing was imported.`)
  }
  const found = new Set<string>()
  for (let i = 0; i < ids.length; i += 200) {
    const result = await projectsDB.queryView<string, string>('project', 'project_id', { keys: ids.slice(i, i + 200) })
    for (const row of result.rows) found.add(row.key)
  }
  return found
}

async function checkProjects(
  plan: ImportPlan,
  allowMissing: boolean,
  find: (ids: string[]) => Promise<Set<string>>,
  log: (m: string) => void
): Promise<void> {
  const strictIds = [...new Set(plan.plates.map(p => p.projectId).filter((x): x is string => !!x))]
  const guessedIds = [...new Set(plan.plates.flatMap(p => p.guessedProjectIds))].filter(id => !strictIds.includes(id))
  const found = await find([...strictIds, ...guessedIds])
  const missing = strictIds.filter(id => !found.has(id))
  log(`Projects: ${strictIds.length - missing.length}/${strictIds.length} referenced LIMS projects found; ${guessedIds.filter(id => found.has(id)).length}/${guessedIds.length} guessed from plate names`)

  // A guess may be wrong, so an unknown guessed project is dropped instead of aborting.
  const unknownGuesses = guessedIds.filter(id => !found.has(id))
  if (unknownGuesses.length > 0) {
    for (const plate of plan.plates) plate.guessedProjectIds = plate.guessedProjectIds.filter(id => found.has(id))
    plan.warnings.push(`${unknownGuesses.length} project id(s) guessed from plate names are not in the projects database and were not linked: ${unknownGuesses.join(', ')}`)
  }
  if (missing.length > 0) {
    const message = `${missing.length} referenced project(s) not in the projects database: ${missing.join(', ')}`
    if (!allowMissing) throw new Error(`${message}. Aborting (use --allow-missing-projects for a rehearsal).`)
    plan.warnings.push(`${message}. Those plates are imported without a project link.`)
  }
}

async function checkBarcodes(plan: ImportPlan): Promise<void> {
  const codes = plan.plates.map(p => p.barcode?.toLowerCase()).filter((x): x is string => !!x)
  for (let i = 0; i < codes.length; i += 200) {
    const result = await couchDB.queryView<string, null>('firn-inventory', 'by_barcode', {
      keys: codes.slice(i, i + 200),
      include_docs: true,
      reduce: false
    })
    const foreign = result.rows.filter(r => !isImported(r.doc))
    if (foreign.length > 0) {
      throw new Error(`Barcode(s) already used by non-imported documents: ${foreign.map(r => r.key).join(', ')}`)
    }
  }
}

/* ------------------------------------------------------------ find / wipe */

async function findExisting(freezerName: string): Promise<{ equipment: StorageEquipment | null, strayItems: InventoryItem[] }> {
  const equipment = (await EquipmentService.getAllEquipment()).find(e => e.name === freezerName) ?? null
  const items = await couchDB.queryView<string, null, InventoryItem>('firn-inventory', 'by_type', {
    key: 'inventoryItem',
    include_docs: true,
    reduce: false
  })
  const strayItems = items.rows.map(r => r.doc).filter((d): d is InventoryItem => !!d && isImported(d))
  return { equipment, strayItems }
}

async function collectSubtree(root: StorageEquipment): Promise<{ _id: string, _rev: string }[]> {
  const ordered: { _id: string, _rev: string }[] = []
  let frontier: { id: string, type: string }[] = [{ id: root._id, type: 'storageEquipment' }]
  while (frontier.length > 0) {
    const next: { id: string, type: string }[] = []
    for (const node of frontier) {
      const result = await couchDB.queryView<[string, string], null, Container | InventoryItem>('firn-inventory', 'by_parent', {
        key: [node.type, node.id],
        include_docs: true,
        reduce: false
      })
      for (const row of result.rows) {
        if (!row.doc) continue
        ordered.push({ _id: row.doc._id, _rev: row.doc._rev! })
        if (row.doc.type === 'container') next.push({ id: row.doc._id, type: 'container' })
      }
    }
    frontier = next
  }
  return ordered
}

/** Delete the freezer, everything below it and every imported plate that has no parent. Leaf-first. */
async function wipe(equipment: StorageEquipment | null, strayItems: InventoryItem[], log: (m: string) => void): Promise<void> {
  const docs = new Map<string, string>() // id → rev, insertion order = parents before children
  if (equipment) {
    for (const d of await collectSubtree(equipment)) docs.set(d._id, d._rev)
  }
  for (const item of strayItems) docs.set(item._id, item._rev!)
  const ids = [...docs.keys()].reverse()
  for (const id of ids) await couchDB.deleteDocument(id, docs.get(id)!)
  if (equipment) await couchDB.deleteDocument(equipment._id, equipment._rev!)
  log(`Deleted ${ids.length} documents${equipment ? ` and equipment "${equipment.name}"` : ''}`)
}

/** Remove a previous import of `freezerName`: the freezer, its contents and the imported plates without parent. */
export async function removeImported(freezerName: string, log: (m: string) => void = () => {}): Promise<void> {
  const { equipment, strayItems } = await findExisting(freezerName)
  await wipe(equipment, strayItems, log)
}

/* ------------------------------------------------------------------ stages */

async function ensureUsers(plan: ImportPlan, log: (m: string) => void) {
  const byEmail = new Map<string, FirnUser>()
  let created = 0
  let existing = 0
  for (const u of plan.users) {
    const found = await couchDB.queryView<string, null, FirnUser>('firn-users', 'by_googleEmail', {
      key: u.email,
      include_docs: true
    })
    const doc = found.rows[0]?.doc
    if (doc) {
      byEmail.set(u.email, doc)
      existing++
      continue
    }
    const user = await UserService.createUserByAdmin({
      googleGivenName: u.given,
      googleFamilyName: u.family,
      googleEmail: u.email,
      isAdmin: u.isAdmin
    })
    if (!user) throw new Error(`Could not create user ${u.email}`)
    byEmail.set(u.email, user)
    created++
  }
  log(`Users: ${created} created, ${existing} already present`)
  return { byEmail, created, existing }
}

async function ensureRoom(location: string, log: (m: string) => void): Promise<Room> {
  const existing = (await RoomService.getAllRooms()).find(r => r.name === location)
  if (existing) return existing
  const m = /^([A-D])(\d)(\d+)$/.exec(location)
  if (!m) throw new Error(`Room "${location}" does not exist and its name cannot be split into building/floor/number; create it first.`)
  const room = await RoomService.createRoom({
    name: location,
    label: null,
    description: null,
    roomNumber: Number(m[3]),
    roomType: 'Laboratory',
    building: BUILDINGS[m[1]!]!,
    floor: Number(m[2])
  })
  log(`Created room ${room.name} (${room.slug})`)
  return room
}

/** Patch status, log and timestamps of a freshly created plate in one write. */
async function finalizePlate(
  doc: InventoryItem,
  plate: PlannedPlate,
  users: Map<string, FirnUser>,
  acting: FirnUser,
  withLogs: boolean
): Promise<void> {
  const expectedLast: Record<string, string[]> = {
    available: ['register', 'return'],
    in_use: ['checkout'],
    disposed: ['dispose'],
    consigned: ['consign'],
    lost: ['post_missing']
  }
  let actionLog: InventoryActionLogEntry[] = doc.actionLog
  if (withLogs && plate.log.length > 0) {
    actionLog = plate.log.map(e => ({
      actionType: e.actionType as InventoryActionLogEntry['actionType'],
      firnUser: toUserRef(users.get(e.userEmail) ?? acting),
      timestamp: e.timestamp,
      notes: e.notes
    }))
  }
  const lastType = actionLog[actionLog.length - 1]?.actionType
  const hasMatchingEntry = withLogs && plate.log.length > 0 && expectedLast[plate.status]!.includes(lastType!)
  const synthetic: InventoryActionLogEntry[] = []
  if (plate.status === 'lost') {
    synthetic.push({
      actionType: 'post_missing',
      firnUser: toUserRef(acting),
      timestamp: new Date().toISOString(),
      notes: `Imported from Plate Juggler as lost. ${plate.lostReason ?? ''}`.trim()
    })
  }
  else if (plate.status !== 'available' && !hasMatchingEntry) {
    synthetic.push({
      actionType: 'note',
      firnUser: toUserRef(acting),
      timestamp: new Date().toISOString(),
      notes: `Imported from Plate Juggler with status "${plate.status}"${withLogs ? '; the old log has no matching entry' : ''}.`
    })
  }
  const finalLog = [...actionLog, ...synthetic]
  const updated: InventoryItem = {
    ...doc,
    status: plate.status,
    actionLog: finalLog,
    createdAt: withLogs && plate.log.length > 0 ? plate.log[0]!.timestamp : doc.createdAt,
    updatedAt: finalLog[finalLog.length - 1]?.timestamp ?? doc.updatedAt
  }
  if (updated.status === doc.status && finalLog.length === doc.actionLog.length && !withLogs) return
  await couchDB.updateDocument(doc._id, updated, doc._rev!)
}

/* -------------------------------------------------------------------- main */

export async function runMigration(opts: MigrationOptions): Promise<MigrationReport> {
  const log = opts.log ?? ((m: string) => console.log(m))
  const withLogs = opts.logs ?? true

  const plan = buildPlan(parseDump(readFileSync(opts.dumpPath, 'utf8')))
  const statusCounts: Record<string, number> = {}
  for (const p of plan.plates) statusCounts[p.status] = (statusCounts[p.status] ?? 0) + 1
  log(`Dump: ${plan.users.length} users, ${plan.racks.length} racks, ${plan.boxes.length} boxes to create, ${plan.plates.length} plates ${JSON.stringify(statusCounts)}`)

  if (plan.errors.length > 0) {
    throw new Error(`The dump cannot be imported:\n  ${plan.errors.slice(0, 20).join('\n  ')}${plan.errors.length > 20 ? `\n  … ${plan.errors.length - 20} more` : ''}`)
  }

  // ---- preflight (reads only)
  if (!(await couchDB.testConnection())) throw new Error('The Firn database is unreachable. Nothing was imported.')
  log(`Target database: ${couchDB.database}`)
  await checkProjects(plan, opts.allowMissingProjects ?? false, opts.findProjects ?? findProjectsInDatabase, log)
  await checkBarcodes(plan)
  const { equipment: oldEquipment, strayItems } = await findExisting(plan.storage.name)
  const exists = !!oldEquipment || strayItems.length > 0
  if (exists && !opts.force) {
    throw new Error(`"${plan.storage.name}" or imported plates already exist in "${couchDB.database}". Re-run with --force to replace them.`)
  }
  if (exists && !opts.dryRun && !opts.yes) {
    throw new Error(`--force would delete "${plan.storage.name}", its contents and ${strayItems.length} imported plates in "${couchDB.database}". Add --yes to confirm.`)
  }
  for (const w of plan.warnings) log(`warning: ${w}`)

  const report: MigrationReport = {
    dryRun: !!opts.dryRun,
    users: { created: 0, existing: 0 },
    racks: plan.racks.length,
    boxes: plan.boxes.length,
    plates: statusCounts,
    warnings: plan.warnings,
    counterMismatches: []
  }
  if (opts.dryRun) {
    log('Dry run: nothing written.')
    return report
  }

  // ---- write
  if (exists) await wipe(oldEquipment, strayItems, log)

  const { byEmail, created, existing } = await ensureUsers(plan, log)
  report.users = { created, existing }
  const acting = (opts.actingEmail ? byEmail.get(opts.actingEmail.toLowerCase()) : undefined)
    ?? byEmail.get(plan.users.find(u => u.isAdmin)?.email ?? '')
  if (!acting) throw new Error(`Acting user "${opts.actingEmail ?? '(first admin)'}" not found among the imported users.`)

  const room = await ensureRoom(plan.storage.location, log)
  const freezer = await EquipmentService.createEquipment({
    parentSlug: room.slug,
    equipmentType: 'Freezer',
    name: plan.storage.name,
    description: plan.storage.description,
    temperatureCategory: 'deep_freezer',
    capacity: [{ type: 'Rack', capacity: plan.racks.length }]
  })
  log(`Created freezer ${freezer.name} (${freezer.slug}) in ${room.name}`)

  const rackDocs = new Map<number, Container>()
  for (const rack of plan.racks) {
    rackDocs.set(rack.oldId, await ContainerService.createContainer({
      containerType: 'Rack',
      name: rack.name,
      description: rack.description,
      temperatureCategory: 'deep_freezer',
      parentSlug: freezer.slug,
      parentKind: 'equipment',
      capacity: rackCapacity(rack.layout)
    }, acting))
  }
  const rackByOldId = new Map(plan.racks.map(r => [r.oldId, r]))

  const boxDocs = new Map<string, Container>() // `${rack}:${row}:${col}`
  for (const box of plan.boxes) {
    const rack = rackByOldId.get(box.rackOldId)!
    if (rack.layout.kind !== 'boxGrid') continue
    boxDocs.set(`${box.rackOldId}:${box.row}:${box.column}`, await ContainerService.createContainer({
      containerType: 'Box',
      name: box.name,
      temperatureCategory: 'deep_freezer',
      parentSlug: rackDocs.get(box.rackOldId)!.slug,
      parentKind: 'container',
      position: { row: box.row, column: box.column },
      capacity: [{ layout: 'count', childKind: 'item', type: 'plate', capacity: rack.layout.boxCapacity }]
    }, acting))
  }
  log(`Created ${rackDocs.size} racks and ${boxDocs.size} boxes`)

  // Placed plates first (their positions were validated in the plan), then the unplaced ones.
  const ordered = [...plan.plates.filter(p => p.placement), ...plan.plates.filter(p => !p.placement)]
  let done = 0
  for (const plate of ordered) {
    const base = {
      category: 'plate' as const,
      name: plate.plateId,
      barcode: plate.barcode,
      projectIds: plate.projectId ? [plate.projectId] : plate.guessedProjectIds.length > 0 ? plate.guessedProjectIds : null,
      notes: plate.guessedProjectIds.length > 0
        ? `Project link guessed from the plate name (${plate.guessedProjectIds.join(', ')}); please verify.`
        : null,
      metadata: { import: { source: IMPORT_SOURCE, plateId: plate.plateId } }
    }
    let doc: InventoryItem
    if (plate.placement) {
      const { rackOldId, row, column } = plate.placement
      const rack = rackByOldId.get(rackOldId)!
      let target: Pick<CreateItemSchemaInput, 'parentSlug' | 'parentKind' | 'position'>
      if (rack.layout.kind === 'boxGrid') {
        target = { parentSlug: boxDocs.get(`${rackOldId}:${row}:${column}`)!.slug, parentKind: 'container' }
      }
      else if (rack.layout.kind === 'plateGrid') {
        target = { parentSlug: rackDocs.get(rackOldId)!.slug, parentKind: 'container', position: { row, column } }
      }
      else {
        target = { parentSlug: rackDocs.get(rackOldId)!.slug, parentKind: 'container' }
      }
      doc = await ItemService.createItem({ ...base, ...target }, acting)
    }
    else {
      doc = await ItemService.registerExpectedItem(base, acting)
    }
    await finalizePlate(doc, plate, byEmail, acting, withLogs)
    if (++done % 100 === 0) log(`  plates: ${done}/${ordered.length}`)
  }
  log(`Created ${done} plates`)

  // ---- reconcile the server-owned occupancy counters with what was planned
  const expected = new Map<string, number>() // container _id → expected `stored`
  for (const rack of plan.racks) {
    const n = rack.layout.kind === 'boxGrid'
      ? plan.boxes.filter(b => b.rackOldId === rack.oldId).length
      : plan.plates.filter(p => p.placement?.rackOldId === rack.oldId).length
    expected.set(rackDocs.get(rack.oldId)!._id, n)
  }
  for (const [key, doc] of boxDocs) {
    const [r, row, col] = key.split(':').map(Number) as [number, number, number]
    expected.set(doc._id, plan.plates.filter(p => p.placement?.rackOldId === r && p.placement?.row === row && p.placement?.column === col).length)
  }
  for (const [id, want] of expected) {
    const doc = await ContainerService.getContainer(id)
    const stored = doc?.capacity?.[0]?.stored
    if (stored !== want) report.counterMismatches.push(`${doc?.name ?? id}: stored=${stored}, expected ${want}`)
  }
  log(report.counterMismatches.length === 0
    ? 'Occupancy counters match the plan.'
    : `Counter mismatches:\n  ${report.counterMismatches.join('\n  ')}`)
  log('Done. Restart the app (or wait for the next full rebuild) so the search index picks up the new documents.')
  return report
}

/* --------------------------------------------------------------------- CLI */

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'dry-run': { type: 'boolean' },
      'force': { type: 'boolean' },
      'yes': { type: 'boolean' },
      'as': { type: 'string' },
      'allow-missing-projects': { type: 'boolean' },
      'no-logs': { type: 'boolean' }
    }
  })
  const dumpPath = positionals[0]
  if (!dumpPath) {
    console.error('usage: pnpm db:migrate-plates <dump.sql> [--dry-run] [--force --yes] [--as <email>] [--allow-missing-projects] [--no-logs]')
    process.exit(1)
  }
  try {
    await runMigration({
      dumpPath,
      dryRun: values['dry-run'],
      force: values.force,
      yes: values.yes,
      actingEmail: values.as,
      allowMissingProjects: values['allow-missing-projects'],
      logs: !values['no-logs']
    })
  }
  catch (error) {
    console.error('❌ Migration failed:', error instanceof Error ? error.message : error)
    process.exit(1)
  }
}

// Run only as a script, not when imported by the tests.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  void main()
}
