// Minimal, dependency-free parser for mysqldump / Sequel Pro dumps.
// Extracts CREATE TABLE column definitions and INSERT ... VALUES rows.

export type SqlValue = string | number | null
export type Row = Record<string, SqlValue>

export interface Column {
  name: string
  type: string // raw SQL type, e.g. "varchar(100)" or "int(11) unsigned"
  nullable: boolean
  primaryKey: boolean
}

export interface Table {
  name: string
  columns: Column[]
  rows: Row[]
}

const ESCAPES: Record<string, string> = {
  0: '\0',
  b: '\b',
  n: '\n',
  r: '\r',
  t: '\t',
  Z: '\x1a'
}

/** Parse one `(...)` tuple starting at `i` (which must point at "("). */
function parseTuple(sql: string, start: number): { values: SqlValue[], end: number } {
  let i = start + 1
  const values: SqlValue[] = []
  while (i < sql.length) {
    const ch = sql[i]
    if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r') {
      i++
    }
    else if (ch === ',') {
      i++
    }
    else if (ch === ')') {
      return { values, end: i + 1 }
    }
    else if (ch === '\'') {
      let out = ''
      i++
      for (;;) {
        if (i >= sql.length) throw new Error('Unterminated string literal')
        const c = sql[i]
        if (c === '\\') {
          const n = sql[i + 1]
          out += ESCAPES[n ?? ''] ?? n ?? '' // \' \" \\ \% \_ fall through as the char itself
          i += 2
        }
        else if (c === '\'') {
          if (sql[i + 1] === '\'') {
            out += '\''
            i += 2
          }
          else {
            i++
            break
          }
        }
        else {
          out += c
          i++
        }
      }
      values.push(out)
    }
    else {
      let j = i
      while (j < sql.length && sql[j] !== ',' && sql[j] !== ')') j++
      const tok = sql.slice(i, j).trim()
      values.push(tok.toUpperCase() === 'NULL' ? null : Number(tok))
      i = j
    }
  }
  throw new Error('Unterminated tuple')
}

function parseCreateTable(block: string): { name: string, columns: Column[] } {
  const name = /CREATE TABLE `([^`]+)`/.exec(block)![1]!
  const pk = new Set(
    [...block.matchAll(/PRIMARY KEY \(([^)]+)\)/g)].flatMap(m =>
      [...m[1]!.matchAll(/`([^`]+)`/g)].map(x => x[1]!)
    )
  )
  const columns: Column[] = []
  for (const line of block.split('\n')) {
    const m = /^\s+`([^`]+)`\s+(.+?),?\s*$/.exec(line)
    if (!m) continue
    const [, colName = '', rest = ''] = m
    const type = /^([a-z]+(?:\([^)]*\))?(?:\s+unsigned)?)/i.exec(rest)?.[1] ?? rest
    columns.push({
      name: colName,
      type,
      nullable: !/NOT NULL/i.test(rest),
      primaryKey: pk.has(colName)
    })
  }
  return { name, columns }
}

export function parseDump(sql: string): Table[] {
  const tables = new Map<string, Table>()

  for (const m of sql.matchAll(/CREATE TABLE `[^`]+` \([\s\S]*?\n\)[^;]*;/g)) {
    const { name, columns } = parseCreateTable(m[0])
    tables.set(name, { name, columns, rows: [] })
  }

  const insertRe = /INSERT INTO `([^`]+)` \(([^)]+)\)\s*VALUES\s*/g
  for (let m = insertRe.exec(sql); m; m = insertRe.exec(sql)) {
    const table = tables.get(m[1]!)
    if (!table) throw new Error(`INSERT into unknown table ${m[1]}`)
    const cols = [...m[2]!.matchAll(/`([^`]+)`/g)].map(x => x[1]!)
    let i = insertRe.lastIndex
    for (;;) {
      while (/\s/.test(sql[i]!)) i++
      if (sql[i] !== '(') throw new Error(`Expected "(" at offset ${i}`)
      const { values, end } = parseTuple(sql, i)
      if (values.length !== cols.length) {
        throw new Error(`Row has ${values.length} values, expected ${cols.length} (${table.name})`)
      }
      table.rows.push(Object.fromEntries(cols.map((c, k) => [c, values[k] ?? null])))
      i = end
      while (/\s/.test(sql[i]!)) i++
      if (sql[i] === ',') {
        i++
        continue
      }
      if (sql[i] === ';') break
      throw new Error(`Unexpected "${sql[i]}" at offset ${i}`)
    }
    insertRe.lastIndex = i
  }
  return [...tables.values()]
}
