# Migrating the Plate Juggler inventory

`scripts/sql-import/` imports a Sequel Pro / mysqldump export of the old `genomics_plates` database (MariaDB 5.5, tables `plates`, `racks`, `storage`, `users`) into Firn. The table layout has not changed, so the script can be run again later against a fresh dump.

```bash
# read-only check: parses the dump, resolves projects and barcodes, prints the plan
pnpm db:migrate-plates data/plate_juggler/<dump>.sql --dry-run

# import
pnpm db:migrate-plates data/plate_juggler/<dump>.sql

# replace a previous import (see "Re-running")
pnpm db:migrate-plates data/plate_juggler/<dump>.sql --force --yes
```

The dump lives in `data/plate_juggler/`, which is gitignored: it contains password hashes. The script never prints them and never imports them (users log in with OAuth).

| Option | Meaning |
| --- | --- |
| `--dry-run` | Run all checks, write nothing. |
| `--force` | Delete the previous import first. Needs `--yes` when something would be deleted. |
| `--as <email>` | User recorded as actor for the services. Default: the first imported admin. |
| `--allow-missing-projects` | Only for rehearsals: unknown LIMS projects become warnings. |
| `--no-logs` | Do not import the old audit logs. |

The database comes from the usual `CLOUDANT_*` variables, and the projects database must be reachable too. The script prints the target database before it writes.

## What is created

| Old | Firn |
| --- | --- |
| `users` | One `FirnUser` per e-mail via `UserService.createUserByAdmin`; `user_auth = 3` becomes admin. Names come from `first.last@…` (fix them in the UI if needed; the Google login fills in the real ones). Users that already exist (matched by e-mail) are left alone. |
| `storage` F83 | Equipment `Freezer`, category `deep_freezer`, in the room named like `storage_location` (A3330). The room is created (Alfa, floor 3, room 330) if it does not exist. |
| racks A1–A8 (cols 4, slots 4) | `Rack` with a grid of `Box` containers (rows × 4 columns, 1 level). Each old col/row cell that holds a plate becomes one `Box` named `A1 R3C2` with a count capacity of 4 plates. The dump has no stacking order, so plates in a box have no position. |
| racks B1–C6 (slots 1) | `Rack` with a plate grid (16 rows × 6 columns). Plates sit at their old col/row. |
| rack D1 (one cell, 4 slots) | `Rack` with a count capacity of 4 plates. |
| plates | Items of category `plate`, named like the old `plate_id`. |

Plate status:

| Old | New | Placement |
| --- | --- | --- |
| `checked_in` | `available` | Old rack/col/row. |
| `checked_out` | `in_use` | The cell of its last logged position (the app keeps the parent on checkout, so a later return works). If that cell is gone or full, another plate has taken its place, so nobody has seen the plate for a long time: it becomes `lost` (see below). |
| `destroyed` | `disposed` | None. |
| `destroyed`, but the log has no `destroy` entry | `lost` | None. |
| `returned` | `consigned` | None. |

A plate named like `P1234P2` (`^P\d+P\d+$`) gets the barcode `P1234P2` and a link to project `P1234`. Firn stores barcodes in lowercase (`p1234p2`) and lowercases scanned codes too, so a scan of `P1234P2` still resolves. Other plates get a Firn barcode. If their name contains a `P` followed by 3 to 5 digits (`P37653P1_Batch1`, `P34853, L.Eidsmo_25_02`), that id is linked as a guess: all such ids are linked, the plate's notes say that the link was guessed, and a guessed project that is not in the projects database is skipped with a warning instead of aborting the run.

### Audit logs

The old per-plate log replaces the automatic `register` entry: `add → register`, `check_out → checkout`, `check_in → return`, `destroy → dispose`, `return → consign`. User and time are kept; the old message and position code go into the notes. `createdAt`/`updatedAt` follow the first and last entry. A `lost` plate gets a final `post_missing` entry that states the reason (shown in the warnings as well). Should any other plate's status have no matching log entry, a `note` entry explains that the status was taken from the table.

### Lost plates

`lost` means "we do not know whether it still exists, or where". It is used for plates that are `destroyed` in the table although nobody logged a destruction (9 in the 2026-01-13 dump), and for `checked_out` plates whose last cell has been reoccupied or that have no logged position (23). They have no parent and can be located again with the normal `locate` action. Rack and storage logs are not imported.

## Checks before anything is written

The run aborts if

- a plate is `checked_in` in a missing rack, outside the rack grid, or in a full cell;
- a log names a user that is not in `users`, or a log is not valid JSON;
- two barcodes differ only in case, or a barcode is used by a document that is not part of the import;
- the projects database is unreachable or a referenced LIMS project does not exist;
- the freezer or imported plates already exist and `--force` is missing.

The services silently skip unknown project ids when they build a document, which is why the script checks them up front.

## Re-running

`--force` deletes the freezer, everything below it, and every imported plate that has no parent (disposed and consigned plates have none). It finds those plates through `metadata.import.source = 'plate_juggler'`, which every imported plate carries, so do not strip it. Users and the room are kept. Deleting goes straight to the documents: parent counters are not adjusted, because the whole tree goes. Open task steps that point to deleted objects are not cancelled, so only use `--force` while nothing is planned against imported objects.

## Behaviour to know about

- Placed plates go through `ItemService.createItem`, so slugs, barcodes, `stored` counters and `grid_occupancy` are correct. Disposed and consigned plates are registered as unplaced items and then patched directly (status, log, timestamps), because the services do not create an item in a terminal status. After the import the script compares every rack and box counter with the plan and prints mismatches.
- The Meilisearch index is built by the app at startup and by a periodic full rebuild. Restart the app after an import, or wait for the next rebuild.
- Files: `parse-dump.ts` (SQL reader), `mapping.ts` and `plan.ts` (pure mapping, no database), `migrate.ts` (database writes and CLI), `inspect.ts` (profiles a dump). Tests: `tests/integration/sql-import.test.ts`; they stub the project lookup and never write to the projects database.
