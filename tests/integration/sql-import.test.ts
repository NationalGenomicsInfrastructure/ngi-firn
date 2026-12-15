/*
 * Tests for the Plate Juggler SQL migration (scripts/sql-import). The mapping tests are pure; the
 * migration tests run a tiny hand-made dump against the isolated test CouchDB (see
 * tests/setup/integration.ts). The projects database is never touched: the project lookup is injected
 * and ProjectService.getProjectByProjectId is stubbed.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { couchDB } from '../../server/database/couchdb'
import { ensureDatabase, ensureViews } from '../../server/crud/views'
import { ItemService } from '../../server/crud/inventory/items.server'
import { ContainerService } from '../../server/crud/inventory/containers.server'
import { ProjectService } from '../../server/crud/projects.server'
import { RoomService } from '../../server/crud/inventory/rooms.server'
import { removeImported, runMigration } from '../../scripts/sql-import/migrate'
import {
  deriveNames,
  mapLogAction,
  mapStatus,
  parseLogPosition,
  parsePlateName,
  rackLayout
} from '../../scripts/sql-import/mapping'
import type { FirnUser } from '../../types/auth'

describe('sql-import mapping', () => {
  it('derives names from the e-mail local part', () => {
    expect(deriveNames('laia.masvidalsanz@scilifelab.se')).toEqual({ given: 'Laia', family: 'Masvidalsanz' })
    expect(deriveNames('anna.maria.berg@x.se')).toEqual({ given: 'Anna', family: 'Maria Berg' })
    expect(deriveNames('solo@x.se')).toEqual({ given: 'Solo', family: 'Unknown' })
  })

  it('recognises project plates only for the exact P<digits>P<digits> scheme', () => {
    expect(parsePlateName('P1234P2')).toEqual({ projectId: 'P1234' })
    for (const name of ['P1234', 'P1234P1 duplicate', 'P18155_201', 'PP29826P1', '177']) {
      expect(parsePlateName(name)).toBeNull()
    }
  })

  it('parses old position codes', () => {
    expect(parseLogPosition('R0003X03Y05')).toEqual({ rackId: 3, col: 3, row: 5 })
    expect(parseLogPosition('')).toBeNull()
    expect(parseLogPosition('S0001')).toBeNull()
  })

  it('maps statuses and log actions', () => {
    expect(['checked_in', 'checked_out', 'destroyed', 'returned'].map(mapStatus))
      .toEqual(['available', 'in_use', 'disposed', 'consigned'])
    expect(() => mapStatus('lost')).toThrow()
    expect(['add', 'check_out', 'checked_out', 'check_in', 'destroy', 'return', 'weird'].map(mapLogAction))
      .toEqual(['register', 'checkout', 'checkout', 'return', 'dispose', 'consign', 'note'])
  })

  it('picks the rack layout from cols/rows/slots', () => {
    expect(rackLayout({ cols: 4, rows: 6, slots: 4 })).toEqual({ kind: 'boxGrid', rows: 6, columns: 4, boxCapacity: 4 })
    expect(rackLayout({ cols: 6, rows: 16, slots: 1 })).toEqual({ kind: 'plateGrid', rows: 16, columns: 6 })
    expect(rackLayout({ cols: 1, rows: 1, slots: 4 })).toEqual({ kind: 'count', capacity: 4 })
  })
})

/* ---------------------------------------------------------------- fixture dump */

const sqlString = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, '\\\'')}'`
const logJson = (entries: { t: number, user: string, action: string, position?: string, message?: string }[]) =>
  sqlString(JSON.stringify(entries.map(e => ({
    timestamp: e.t,
    user: e.user,
    action: e.action,
    position: e.position ?? '',
    message: e.message ?? e.action
  }))))

const ADMIN = 'ada.admin@scilifelab.se'
const OTHER = 'bo.berg@scilifelab.se'
const FREEZER = 'F83TEST'
const T0 = 1_600_000_000

function fixtureDump(): string {
  const plate = (id: string, status: string, rack: number, col: number, row: number, log: string) =>
    `(${sqlString(id)},'${status}',${rack},${col},${row},${log})`
  const addLog = (position = '') => logJson([{ t: T0, user: ADMIN, action: 'add', position }])
  return `
CREATE TABLE \`plates\` (
  \`plate_id\` varchar(100) NOT NULL DEFAULT '',
  \`status\` varchar(15) DEFAULT NULL,
  \`rack_id\` int(11) DEFAULT NULL,
  \`col\` int(11) DEFAULT NULL,
  \`row\` int(11) DEFAULT NULL,
  \`log\` text,
  PRIMARY KEY (\`plate_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;
INSERT INTO \`plates\` (\`plate_id\`, \`status\`, \`rack_id\`, \`col\`, \`row\`, \`log\`)
VALUES
  ${[
    plate('P9001P1', 'checked_in', 101, 1, 1, addLog('R0101X01Y01')),
    plate('P9001P2', 'checked_in', 101, 1, 1, addLog('R0101X01Y01')),
    plate('ZT plain', 'checked_in', 102, 2, 3, addLog('R0102X02Y03')),
    plate('P9002P1', 'checked_out', 0, 0, 0, logJson([
      { t: T0, user: ADMIN, action: 'add', position: 'R0102X01Y01' },
      { t: T0 + 100, user: OTHER, action: 'check_out', position: 'R0102X01Y01', message: 'out for a run' }
    ])),
    plate('ZT out-fallback', 'checked_out', 0, 0, 0, logJson([
      { t: T0, user: ADMIN, action: 'add', position: 'R0102X02Y03' },
      { t: T0 + 100, user: ADMIN, action: 'check_out', position: 'R0102X02Y03' }
    ])),
    plate('P9003P1', 'destroyed', 0, 0, 0, logJson([
      { t: T0, user: ADMIN, action: 'add' },
      { t: T0 + 50, user: OTHER, action: 'destroy', position: 'R0101X01Y01', message: 'gone' }
    ])),
    plate('ZT returned', 'returned', 0, 0, 0, logJson([
      { t: T0, user: ADMIN, action: 'add' },
      { t: T0 + 60, user: ADMIN, action: 'return' }
    ])),
    // destroyed in the table, but the log never says so: imported as lost
    plate('ZT no destroy entry', 'destroyed', 0, 0, 0, addLog()),
    plate('ZT in D1', 'checked_in', 103, 1, 1, addLog('R0103X01Y01'))
  ].join(',\n  ')};

CREATE TABLE \`racks\` (
  \`rack_id\` int(11) unsigned NOT NULL AUTO_INCREMENT,
  \`rack_name\` varchar(30) DEFAULT NULL,
  \`rack_description\` text,
  \`rack_status\` varchar(15) DEFAULT NULL,
  \`storage_id\` int(11) DEFAULT NULL,
  \`cols\` int(2) DEFAULT NULL,
  \`rows\` int(2) DEFAULT NULL,
  \`slots\` int(11) DEFAULT NULL,
  \`log\` text,
  PRIMARY KEY (\`rack_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;
INSERT INTO \`racks\` (\`rack_id\`, \`rack_name\`, \`rack_description\`, \`rack_status\`, \`storage_id\`, \`cols\`, \`rows\`, \`slots\`, \`log\`)
VALUES
  (101,'TA1','boxes','enabled',1,2,2,2,'[]'),
  (102,'TB1','','enabled',1,2,3,1,'[]'),
  (103,'TD1','slides','enabled',1,1,1,3,'[]');

CREATE TABLE \`storage\` (
  \`storage_id\` int(11) unsigned NOT NULL AUTO_INCREMENT,
  \`storage_status\` varchar(15) DEFAULT NULL,
  \`storage_name\` varchar(50) DEFAULT NULL,
  \`storage_description\` text,
  \`storage_type\` varchar(10) DEFAULT NULL,
  \`storage_temp\` int(3) DEFAULT NULL,
  \`storage_location\` varchar(50) DEFAULT NULL,
  \`log\` text,
  PRIMARY KEY (\`storage_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;
INSERT INTO \`storage\` (\`storage_id\`, \`storage_status\`, \`storage_name\`, \`storage_description\`, \`storage_type\`, \`storage_temp\`, \`storage_location\`, \`log\`)
VALUES
  (1,'enabled','${FREEZER}','Test freezer','freezer',-80,'A3999','[]');

CREATE TABLE \`users\` (
  \`uid\` int(11) NOT NULL AUTO_INCREMENT,
  \`user_email\` varchar(100) DEFAULT NULL,
  \`user_hash\` char(32) DEFAULT NULL,
  \`user_auth\` int(1) DEFAULT NULL,
  PRIMARY KEY (\`uid\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8;
INSERT INTO \`users\` (\`uid\`, \`user_email\`, \`user_hash\`, \`user_auth\`)
VALUES
  (1,'${ADMIN}','x',3),
  (2,'${OTHER}','x',1);
`
}

/* ------------------------------------------------------------------- migration */

const projectIds = ['P9001', 'P9002', 'P9003']
const findAll = async (ids: string[]) => new Set(ids.filter(id => projectIds.includes(id)))
const silent = () => {}

let dumpDir: string
let dumpPath: string

async function importedItems() {
  const all = await ItemService.getAllItems()
  return all.filter(i => (i.metadata as { import?: { source?: string } } | null)?.import?.source === 'plate_juggler')
}

async function testUsers(): Promise<FirnUser[]> {
  const rows = await Promise.all([ADMIN, OTHER].map(email =>
    couchDB.queryView<string, null, FirnUser>('firn-users', 'by_googleEmail', { key: email, include_docs: true })))
  return rows.flatMap(r => r.rows.map(x => x.doc!))
}

describe('sql-import migration', () => {
  beforeAll(async () => {
    await ensureDatabase()
    await ensureViews()
    await removeImported(FREEZER)
    dumpDir = mkdtempSync(join(tmpdir(), 'sql-import-'))
    dumpPath = join(dumpDir, 'dump.sql')
    writeFileSync(dumpPath, fixtureDump())
    vi.spyOn(ProjectService, 'getProjectByProjectId').mockImplementation(async (projectId: string) => (
      projectIds.includes(projectId)
        ? { _id: `proj:${projectId}`, project_id: projectId, project_name: `Test ${projectId}` } as never
        : null
    ))
  })

  afterAll(async () => {
    await removeImported(FREEZER)
    for (const user of await testUsers()) await couchDB.deleteDocument(user._id, user._rev!)
    const room = (await RoomService.getAllRooms()).find(r => r.name === 'A3999')
    if (room) await couchDB.deleteDocument(room._id, room._rev!)
    rmSync(dumpDir, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  it('imports racks, boxes and plates with the agreed statuses and positions', async () => {
    const report = await runMigration({ dumpPath, findProjects: findAll, log: silent })

    expect(report.users).toEqual({ created: 2, existing: 0 })
    expect(report.racks).toBe(3)
    expect(report.boxes).toBe(1) // only the occupied cell of the box rack
    expect(report.plates).toEqual({ available: 4, in_use: 1, disposed: 1, consigned: 1, lost: 2 })
    expect(report.counterMismatches).toEqual([])
    expect(report.warnings.some(w => w.includes('ZT out-fallback') && w.includes('lost'))).toBe(true)
    expect(report.warnings.some(w => w.includes('ZT no destroy entry') && w.includes('lost'))).toBe(true)

    const users = await testUsers()
    expect(users.find(u => u.googleEmail === ADMIN)?.isAdmin).toBe(true)
    expect(users.find(u => u.googleEmail === OTHER)?.isAdmin).toBe(false)

    const items = new Map((await importedItems()).map(i => [i.name, i]))
    expect(items.size).toBe(9)

    const stacked = items.get('P9001P1')!
    expect(stacked.status).toBe('available')
    expect(stacked.barcode).toBe('p9001p1')
    expect(Object.keys(stacked.projectRefs ?? {})).toEqual(['P9001'])
    const box = await ContainerService.getContainer(stacked.parent!.id)
    expect(box?.name).toBe('TA1 R1C1')
    expect(box?.capacity?.[0]?.stored).toBe(2)
    expect(items.get('P9001P2')!.parent!.id).toBe(box!._id)

    expect(items.get('ZT plain')!.barcode).toMatch(/^fi/) // not a project plate: Firn issues the barcode
    expect(items.get('ZT plain')!.projectRefs).toBeNull()
    expect(items.get('ZT plain')!.position).toMatchObject({ row: 3, column: 2 })

    const out = items.get('P9002P1')!
    expect(out.status).toBe('in_use')
    expect(out.position).toMatchObject({ row: 1, column: 1 }) // its last logged cell was free
    // its last cell was reoccupied by another plate: nobody has seen it since
    const reoccupied = items.get('ZT out-fallback')!
    expect(reoccupied.status).toBe('lost')
    expect(reoccupied.parent).toBeNull()
    expect(reoccupied.position).toBeNull()

    // 'destroyed' in the table, but never logged as destroyed
    expect(items.get('ZT no destroy entry')!.status).toBe('lost')
    expect(items.get('ZT no destroy entry')!.parent).toBeNull()

    expect(items.get('P9003P1')!.status).toBe('disposed')
    expect(items.get('P9003P1')!.parent).toBeNull()
    expect(items.get('ZT returned')!.status).toBe('consigned')
    expect(items.get('ZT in D1')!.parent).not.toBeNull()
  })

  it('replays the old audit log with original users and times', async () => {
    const items = new Map((await importedItems()).map(i => [i.name, i]))
    const users = await testUsers()
    const other = users.find(u => u.googleEmail === OTHER)!

    const disposed = items.get('P9003P1')!
    expect(disposed.actionLog.map(e => e.actionType)).toEqual(['register', 'dispose'])
    expect(disposed.actionLog[1]!.firnUser.id).toBe(other._id)
    expect(disposed.actionLog[1]!.timestamp).toBe(new Date((T0 + 50) * 1000).toISOString())
    expect(disposed.createdAt).toBe(new Date(T0 * 1000).toISOString())

    const noEntry = items.get('ZT no destroy entry')!
    expect(noEntry.actionLog.map(e => e.actionType)).toEqual(['register', 'post_missing'])
    expect(noEntry.actionLog[1]!.notes).toContain('no destroy entry')

    const reoccupied = items.get('ZT out-fallback')!
    expect(reoccupied.actionLog.map(e => e.actionType)).toEqual(['register', 'checkout', 'post_missing'])
    expect(reoccupied.actionLog[2]!.notes).toContain('reoccupied')
  })

  it('refuses to run twice without --force and without --yes', async () => {
    await expect(runMigration({ dumpPath, findProjects: findAll, log: silent })).rejects.toThrow(/--force/)
    await expect(runMigration({ dumpPath, findProjects: findAll, force: true, log: silent })).rejects.toThrow(/--yes/)
  })

  it('replaces a previous import with --force and keeps existing users', async () => {
    const before = await testUsers()
    const report = await runMigration({ dumpPath, findProjects: findAll, force: true, yes: true, log: silent })
    const after = await testUsers()

    expect(report.users).toEqual({ created: 0, existing: 2 })
    expect(after.map(u => u._id).sort()).toEqual(before.map(u => u._id).sort())
    expect((await importedItems()).length).toBe(9) // no duplicates, unparented plates were replaced too
    expect(report.counterMismatches).toEqual([])
  })

  it('aborts before writing when a referenced project is missing', async () => {
    await expect(runMigration({
      dumpPath,
      findProjects: async () => new Set(['P9001']),
      force: true,
      yes: true,
      log: silent
    })).rejects.toThrow(/not in the projects database/)
    expect((await importedItems()).length).toBe(9) // the previous import was not touched

    const rehearsal = await runMigration({
      dumpPath,
      findProjects: async () => new Set(['P9001']),
      allowMissingProjects: true,
      dryRun: true,
      force: true,
      log: silent
    })
    expect(rehearsal.dryRun).toBe(true)
  })
})
