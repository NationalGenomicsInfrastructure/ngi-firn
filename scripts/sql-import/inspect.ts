// Usage: node src/inspect.ts <dump.sql> [--export-dir <dir>]
// Prints a structural profile of every table. With --export-dir, also writes
// one JSON file per table (users.user_hash is dropped from the export).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseDump, type Row, type SqlValue } from "./parse-dump.ts";

const args = process.argv.slice(2);
const file = args[0];
if (!file) {
  console.error("usage: node src/inspect.ts <dump.sql> [--export-dir <dir>]");
  process.exit(1);
}
const exportDir = args.includes("--export-dir") ? args[args.indexOf("--export-dir") + 1] : null;

const tables = parseDump(readFileSync(file, "utf8"));
const SENSITIVE = new Set(["users.user_hash"]);

function tally(rows: Row[], col: string, top = 8): string {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(String(r[col]), (counts.get(String(r[col])) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([k, n]) => `${k}=${n}`)
    .join(", ");
}

for (const t of tables) {
  console.log(`\n=== ${t.name}: ${t.rows.length} rows ===`);
  for (const c of t.columns) {
    const vals: SqlValue[] = t.rows.map((r) => r[c.name]);
    const nulls = vals.filter((v) => v === null).length;
    const empties = vals.filter((v) => v === "").length;
    const distinct = new Set(vals).size;
    console.log(
      `  ${c.name.padEnd(20)} ${c.type.padEnd(18)} ${c.primaryKey ? "PK " : "   "}` +
        `null=${nulls} empty=${empties} distinct=${distinct}`,
    );
  }
}

// Categorical columns + the JSON "log" columns
const get = (n: string) => tables.find((t) => t.name === n)!;
console.log("\n--- categorical values ---");
console.log("plates.status :", tally(get("plates").rows, "status"));
console.log("racks.rack_status:", tally(get("racks").rows, "rack_status"));
console.log("storage.storage_status:", tally(get("storage").rows, "storage_status"));
console.log("storage.storage_type  :", tally(get("storage").rows, "storage_type"));
console.log("users.user_auth:", tally(get("users").rows, "user_auth"));

console.log("\n--- JSON log columns ---");
for (const t of tables) {
  if (!t.columns.some((c) => c.name === "log")) continue;
  let bad = 0;
  let entries = 0;
  const actions = new Map<string, number>();
  const keySets = new Map<string, number>();
  const posTypes = new Map<string, number>();
  for (const r of t.rows) {
    try {
      const log = JSON.parse(String(r.log));
      if (!Array.isArray(log)) throw new Error("not an array");
      for (const e of log) {
        entries++;
        actions.set(e.action, (actions.get(e.action) ?? 0) + 1);
        const ks = Object.keys(e).sort().join(",");
        keySets.set(ks, (keySets.get(ks) ?? 0) + 1);
        posTypes.set(typeof e.position, (posTypes.get(typeof e.position) ?? 0) + 1);
      }
    } catch {
      bad++;
    }
  }
  console.log(`${t.name}: ${entries} entries, ${bad} rows with unparseable log`);
  console.log("  actions   :", [...actions].map(([k, v]) => `${k}=${v}`).join(", "));
  console.log("  key sets  :", [...keySets].map(([k, v]) => `[${k}]=${v}`).join(" "));
  console.log("  position types:", [...posTypes].map(([k, v]) => `${k}=${v}`).join(", "));
}

console.log("\n--- relationships / integrity ---");
const rackIds = new Set(get("racks").rows.map((r) => r.rack_id));
const storageIds = new Set(get("storage").rows.map((r) => r.storage_id));
const plates = get("plates").rows;
const orphanPlates = plates.filter((p) => p.rack_id !== 0 && !rackIds.has(p.rack_id));
console.log(`plates with rack_id=0 (no rack): ${plates.filter((p) => p.rack_id === 0).length}`);
console.log(`plates referencing missing rack: ${orphanPlates.length}`);
console.log(
  `racks referencing missing storage: ${get("racks").rows.filter((r) => !storageIds.has(r.storage_id)).length}`,
);
const slotKey = (p: Row) => `${p.rack_id}:${p.col}:${p.row}`;
const occupied = new Map<string, string[]>();
for (const p of plates.filter((p) => p.status === "checked_in")) {
  occupied.set(slotKey(p), [...(occupied.get(slotKey(p)) ?? []), String(p.plate_id)]);
}
console.log(`checked_in plates sharing a rack slot: ${[...occupied.values()].filter((v) => v.length > 1).length} slots`);
console.log(
  `plate_ids with leading/trailing whitespace: ${plates.filter((p) => String(p.plate_id) !== String(p.plate_id).trim()).length}`,
);
const lower = new Map<string, number>();
for (const p of plates) lower.set(String(p.plate_id).toLowerCase(), (lower.get(String(p.plate_id).toLowerCase()) ?? 0) + 1);
console.log(`plate_ids that collide when case-folded: ${[...lower.values()].filter((n) => n > 1).length}`);

if (exportDir) {
  mkdirSync(exportDir, { recursive: true });
  for (const t of tables) {
    const rows = t.rows.map((r) =>
      Object.fromEntries(Object.entries(r).filter(([k]) => !SENSITIVE.has(`${t.name}.${k}`))),
    );
    writeFileSync(join(exportDir, `${t.name}.json`), JSON.stringify(rows, null, 2));
  }
  console.log(`\nWrote JSON exports to ${exportDir}`);
}
