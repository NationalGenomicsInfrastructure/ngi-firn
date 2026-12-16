# Copilot Instructions for NGI Firn

NGI Firn is a **Nuxt 4** laboratory freezer inventory management system for the National Genomics Infrastructure of Sweden. It uses Vue 3, TypeScript, CouchDB, tRPC, and UnaUI.

## Commands

```bash
pnpm dev           # Start dev server (http://localhost:3000)
pnpm dev-https     # Start with HTTPS (requires mkcert; set LOCALHOST_HTTPS_KEY/CERT)
pnpm build         # Production build
pnpm build-analyze # Production build with bundle size analysis
pnpm typecheck     # TypeScript type-check (not run during dev, only at build)
pnpm lint          # ESLint
pnpm db:test       # Verify CouchDB connection
pnpm test          # Run the Vitest integration suite (needs a live CouchDB)
pnpm test:barcode  # Run only the barcode scan resolver integration test
pnpm test:typecheck # Type-check the integration test suite
pnpm db:init       # Create first admin user (set FIRST_ADMIN_EMAIL first)
```

Tests use **Vitest**, run as integration tests against a live CouchDB. The suite is
self-contained: `tests/setup/integration.ts` redirects the app to a dedicated,
disposable database (`CLOUDANT_TEST_DATABASE`, default `firn_test`, never the
`CLOUDANT_DATABASE` app database), and each test creates its own throwaway fixture
(an approved user, a room and an inventory hierarchy, all prefixed `BCTEST`), then
deletes every created document in `afterAll`. Design views are installed via
`ensureViews()` and intentionally left in place.

Write further backend tests in the same style — Vitest files under `tests/integration/`,
sharing the fixture helpers in `tests/integration/fixtures.ts`. The migrated suite runs
**sequentially** because its cases mutate one shared fixture in order; keep that unless a
new suite isolates its own fixtures. In CI, `.github/workflows/integration-tests.yml`
provides CouchDB as an ephemeral service container (no VPN, no secrets); its
`couchdb-version` matrix value is the single place to change the pinned CouchDB version.
`pnpm` is enforced as the package manager (a `preinstall` script blocks npm/yarn).
Node ≥ 24 is required.

## Feature Development Workflow

When building a new feature, work through these layers **in order**. Each step is a natural stopping point — commit after completing it before moving on. This keeps the diff reviewable and makes it easy to step through the work incrementally.

1. **Types** (`types/`) — Define TypeScript interfaces for any new document types, extending `BaseDocument`. Increment `schema` if modifying an existing document shape.
2. **Database** (`server/crud/`) — Implement the service class methods (create, read, update, delete) that talk to CouchDB via `CouchDBConnector`.
3. **tRPC routers** (`server/trpc/routers/`) — Expose the CRUD operations as tRPC procedures. Choose the right procedure type (`authedProcedure`, `adminProcedure`, etc.) and wire up input validation.
4. **Schemas** (`schemas/`) — Write the Zod schemas for procedure inputs. These are also used by REST handlers if needed.
5. **Queries** (`app/utils/queries/`) — Define query keys and `defineQueryOptions` entries for data the UI needs to read.
6. **Mutations** (`app/utils/mutations/`) — Implement `defineMutation` wrappers with optimistic updates, rollback, and cache invalidation.
7. **Composables** (`app/composables/`) — Add shared reactive logic if multiple components need the same derived state or side effects.
8. **Components** (`app/components/`) — Build the UI building blocks.
9. **Pages** (`app/pages/`) — Assemble components into routed pages. This is the final step.

> Agents should **commit after each step** rather than delivering everything as one large changeset. Smaller, focused commits are much easier to review.

## Architecture

### Nuxt 4 Directory Layout

This project uses the **Nuxt 4 compatibility layout** (`future: { compatibilityVersion: 4 }`), which means files live under three top-level source directories — not in the project root as in Nuxt 3:

| Directory | Purpose |
|-----------|---------|
| `app/` | Client-side: pages, components, composables, layouts, middleware, plugins, utils |
| `server/` | Server-side: tRPC routers, REST API handlers, CouchDB CRUD, auth, security |
| `shared/` | Code shared across both sides |
| `types/` | TypeScript interface definitions for all document types |
| `schemas/` | Zod schemas for request validation |

**Nuxt auto-imports** everything in these directories — Vue APIs, composables, components, and server utilities are available without explicit `import` statements.

### Data Flow

```
Client (Vue component / page)
  ↓  useNuxtApp().$trpc.<router>.<procedure>.query() / .mutate()
tRPC router  (server/trpc/routers/)
  ↓  Service classes
CouchDB  (server/database/couchdb.ts → CouchDBConnector)
```

**tRPC is preferred** for all client-server communication. REST API routes (`server/api/`) exist only for OAuth callbacks and a few special cases.

> ⚠️ **Keep `types/*.ts` as `.ts`, never `.d.ts`.** Nuxt's generated tsconfigs set `skipLibCheck`, which skips every `.d.ts`. A broken import there silently becomes `any`, and tRPC output inference then mangles the client types. Type-only files add nothing to the bundle, because their imports are `import type`. In a `.ts` file, a type must be `export`ed to be importable. Details: `docs/typescript.md`, last section.

### tRPC Procedures

Defined in `server/trpc/init.ts`. Use the appropriate procedure type:

| Export | When to use |
|--------|-------------|
| `baseProcedure` | Public, no auth required |
| `authedProcedure` | Logged-in user with `allowLogin` and not retired |
| `adminProcedure` | Admin only (`ctx.secure.isAdmin`) |
| `firnUserProcedure` | Like `authedProcedure`, plus the full `FirnUser` object from DB in context |
| `tokenProcedure` | Allows token-based auth (lab tablets) |

The tRPC context (`server/trpc/init.ts`) populates `ctx.user`, `ctx.secure`, and `ctx.firnUser` from either session cookies or the `Authorization` header token.

Pages for administrators only (everything under `app/pages/administration/`) also need `middleware: ['authadmin']` in `definePageMeta`. It only redirects; `adminProcedure` is what protects the data. In a route middleware, always `return navigateTo(...)`: a bare call does not redirect.

#### Always await the CRUD operation on the server in the tRPC procedure

This is mandatory to implement optimistic updates correctly. If you forget to `await` the server call,  the UI will freeze until the server responds.

```ts
// ❌ BAD: forgets to await the server call
  updateRoom: authedProcedure
    .input(updateRoomSchema)
    .mutation(async ({ input }): Promise<Room> => {
      const { RoomService } = await import('../../../crud/inventory/rooms.server')
      return RoomService.updateRoom(input)
    }),
```

```ts
// ✅ GOOD: awaits the server call
  updateRoom: authedProcedure
    .input(updateRoomSchema)
    .mutation(async ({ input }): Promise<Room> => {
      const { RoomService } = await import('../../../crud/inventory/rooms.server')
      return await RoomService.updateRoom(input)
    }),
```

#### API input shape ≠ stored document shape

Zod schemas in `schemas/` define the **wire/form shape** of data; the document interfaces in `types/inventory.ts` define the **stored CouchDB shape**. When the two differ, the conversion belongs in the `server/crud/*` service — never pass validated input straight into a document field of a different shape.

Design stored shapes so the compiler enforces the conversion: give them **at least one required, server-owned field** that the wire shape lacks. Example: equipment capacity is `{ type, capacity }[]` on the wire but `EquipmentCapacityEntry[]` (`{ type, stored, capacity }[]`) in the document — the required `stored` counter means unconverted input fails typechecking (see `validateAndJoinEquipmentCapacity` for convert-on-write and `displayCapacityToFormCapacity` for flatten-on-read). Avoid all-optional shapes like `Partial<Record<…>>` for stored fields: almost any object is structurally assignable to them, and a bug that stored raw form rows this way compiled cleanly and crashed the frontend at render time.

Two more rules that keep these checks alive:

- **Never add a string index signature to document types** (and never make `BaseDocument` extend `CloudantV1.Document`, which has `[propName: string]: any`): `Omit<T, …>` over an index-signed type collapses every property to `any`, silently disabling typechecking of document literals in the CRUD services.
- Where an external document genuinely is open-shaped (e.g. LIMS `ProjectsDbDocument`), declare `[key: string]: unknown` explicitly — `unknown` still forces narrowing at each access.

Details: `docs/inventory.md`, design decision 11.

### State Management & Data Fetching

Firn uses **Pinia Colada** (`@pinia/colada`) as the data-fetching layer on top of tRPC. Think of it as a cache that sits between your Vue components and the server: components read from the cache, and mutations update both the server and the cache. This means that when one component changes data, every other component that reads the same data automatically sees the update — no manual event passing required.

#### The query key system

Every cached dataset is identified by an **array key**. Keys are defined as factory objects in `app/utils/queries/` and must be used consistently across queries and mutations so cache operations target the right data:

```ts
// app/utils/queries/users.ts
export const USERS_QUERY_KEYS = {
  root: ['users'] as const,
  approved: () => [...USERS_QUERY_KEYS.root, 'approved'] as const,
  pending:  () => [...USERS_QUERY_KEYS.root, 'pending']  as const,
  retired:  () => [...USERS_QUERY_KEYS.root, 'retired']  as const,
  self:     () => [...USERS_QUERY_KEYS.root, 'self']     as const,
} as const
```

The array structure lets Pinia Colada invalidate whole sub-trees: invalidating `['users']` invalidates approved, pending, retired, and self all at once.

> **Why not derive keys from tRPC?** `getQueryKey()` from `trpc-nuxt/client` returns a string, but Pinia Colada requires an array. Hardcoded key factories are the established pattern here.

#### Defining reusable queries

Use `defineQueryOptions` in `app/utils/queries/` to declare queries that can be referenced by both components and mutations:

```ts
// app/utils/queries/users.ts
import { defineQueryOptions } from '@pinia/colada'
import type { DisplayUserToAdmin } from '~~/types/auth'

export const approvedUsersQuery = defineQueryOptions<DisplayUserToAdmin[]>({
  key: USERS_QUERY_KEYS.approved(),
  query: () => {
    const { $trpc } = useNuxtApp()
    return $trpc.users.getApprovedUsers.query()   // note: .query(), not .useQuery()
  }
})
```

In a component, consume it with `useQuery` from Pinia Colada (aliased to avoid the naming clash with tRPC's own `useQuery`):

```ts
import { useQuery as useQueryColada } from '@pinia/colada'

const { state, asyncStatus } = useQueryColada(approvedUsersQuery)
// state.value.data is the cached array; asyncStatus.value is 'idle' | 'loading'
```

> **Naming collision**: Both `@pinia/colada` and `trpc-nuxt` export `useQuery`. Always import Pinia Colada's version under an alias. Missing this alias causes a silent bug where tRPC's hook is called instead, which will break on page reload with a `Cannot stringify a function` serialization error.

> ⚠️ **A query that can throw must not run during server rendering.** `useQuery` fetches in `onServerPrefetch` and rethrows, so a rejected tRPC call (e.g. `NOT_FOUND` for a bad or private task slug) turns a direct page load into a 500. `ssrCatchError: true` does not help: the stored `TRPCClientError` instance cannot be serialised into the payload (`Cannot stringify arbitrary non-POJOs`). Gate such queries with `useQuery(() => ({ ...taskQuery(slug.value), enabled: import.meta.client }))`, as in `app/pages/tasks/details/[taskid].vue`. Details: `docs/trpc.md` → "Pitfall: failing queries during server rendering".

> ⚠️ **All observers of one query key must agree on `enabled`.** Pinia Colada keeps one options object per cache entry, the last observer's, and invalidation refetches only if that one is enabled. A closed dialog watching a page's query with `enabled: isOpen.value` therefore leaves the page stale after every mutation. Give shared queries one composable (as `useTaskSteps` does), or mount the dialog's query only while the dialog is open. Details: `docs/trpc.md` → "Pitfall: one `enabled` per query key".

> ⚠️ **Slugs are URL path segments: build them from names only with `generateSlug`** (`server/database/couchdb.ts`), which keeps `a-z`, `0-9` and hyphens. Server rendering decodes the path before routing, so an encoded `?` cuts the address short on reload although clicking works. Do not tighten input slug schemas: older entities may carry other characters. Details: `docs/data.md` → "Slugs".

#### Defining reusable mutations

Put all mutations in `app/utils/mutations/`, wrapped in `defineMutation()`. This makes them reusable across components without re-creating the mutation state each time.

The mutation function itself calls the tRPC procedure. The four lifecycle callbacks handle the rest:

```ts
// app/utils/mutations/users.ts
import { defineMutation, useMutation, useQueryCache } from '@pinia/colada'

export const deleteUserByAdmin = defineMutation(() => {
  const { mutate, ...mutation } = useMutation({

    // 1. THE ACTUAL SERVER CALL
    mutation: (input: DeleteUserByAdminInput) => {
      const { $trpc } = useNuxtApp()
      return $trpc.users.deleteUserByAdmin.mutate(input)
    },

    // 2. BEFORE the server responds — snapshot state for rollback, apply optimistic update
    onMutate(input) {
      const queryCache = useQueryCache()
      // Snapshot current cache so we can roll back if the server rejects the mutation
      const approved = queryCache.getQueryData<DisplayUserToAdmin[]>(USERS_QUERY_KEYS.approved()) || []

      // Optimistically remove the user from the cache immediately (UI updates instantly)
      queryCache.cancelQueries({ key: USERS_QUERY_KEYS.approved(), exact: true }) // stop any in-flight fetch
      queryCache.setQueryData(USERS_QUERY_KEYS.approved(), approved.filter(u => u.googleId !== input.googleId))

      return { approved } // <-- this object becomes `context` in onError/onSuccess/onSettled
    },

    // 3. IF the server call fails — roll back using the snapshot from onMutate
    onError(error, input, context) {
      const queryCache = useQueryCache()
      // Restore the pre-mutation state from the context snapshot
      queryCache.setQueryData(USERS_QUERY_KEYS.approved(), context.approved ?? [])
      showError(error.message, `User could not be deleted.`)
    },

    // 4. IF the server call succeeds — good place for success notifications
    onSuccess(_data, input) {
      showSuccess(`User deleted successfully.`, `Deleted`)
    },

    // 5. ALWAYS runs after success or error — sync the cache with the real server state
    onSettled() {
      const queryCache = useQueryCache()
      // Mark cache as stale; next time this data is needed it will be re-fetched
      queryCache.invalidateQueries({ key: USERS_QUERY_KEYS.approved(), exact: true })
    },
  })
  return { deleteUser: mutate, ...mutation }
})
```

> **Critical constraint**: `useQueryCache()` requires the Pinia instance to already be injected, so it **must** be called inside each callback individually — not hoisted to the top of `defineMutation`. Declaring it outside the callbacks will throw a runtime error.

#### Using a mutation in a component

```ts
// In a .vue component <script setup>
const { deleteUser, isLoading } = deleteUserByAdmin()
// Call it directly — Pinia Colada runs the full lifecycle automatically
await deleteUser({ googleId: user.googleId, googleGivenName: user.googleGivenName, ... })
```

> **Rule**: call the `defineMutation()` composable (e.g. `deleteUserByAdmin()`) at `<script setup>` scope and only invoke the returned `mutate`/`mutateAsync` inside event or submit handlers. Calling the composable itself inside a handler creates a new effect scope on every invocation that is never cleaned up (memory leak) and logs `[@pinia/colada]: defineMutation() composable was called outside of a component or effect scope`.

#### The optimistic update pattern in detail

The pattern used throughout the codebase for mutations that touch multiple cached lists:

1. **`onMutate`**: Read all relevant lists from the cache, save them as snapshots, then write the expected post-mutation state back immediately. Call `cancelQueries` before `setQueryData` to prevent an in-flight fetch from overwriting your optimistic write. Return all snapshots as the context object.

2. **`onError`**: Receive the context from `onMutate`. Write each snapshot back to restore the previous state. If the snapshot is missing (e.g. the cache was empty when the mutation started), write an empty array or `undefined` rather than leaving stale optimistic data.

3. **`onSettled`**: Invalidate every key that was touched, so the next access fetches fresh data from the server. This runs even if `onError` already rolled back — the refetch will just confirm the rollback.

4. **`onSuccess`**: Keep lightweight. The cache was already updated optimistically in `onMutate`, and `onSettled` will sync it afterward. Use `onSuccess` for notifications or writing returned server data to the cache when the server response contains the authoritative new state.

For mutations that move items between lists (e.g. promoting a pending user to approved), apply all list changes in `onMutate` before returning the snapshots. See `setUserAccessByAdmin` in `app/utils/mutations/users.ts` for the full cross-list pattern.

To **pre-fetch and ensure** a query is populated before use:

```ts
const queryCache = useQueryCache()
queryCache.refresh(queryCache.ensure(approvedUsersQuery))
```

#### tRPC call convention by context

| Location | Pattern |
|----------|---------|
| Inside `defineMutation` / `defineQueryOptions` callback | `const { $trpc } = useNuxtApp()` then `.query()` / `.mutate()` |
| Inside a Vue component | Same as above |
| Outside a component (plain utility function) | Cannot use hooks — pass `$trpc` as a parameter or call from a composable context |

### Database (CouchDB)

CouchDB documents must include:

- `_id` / `_rev`: Managed by CouchDB
- `type`: Document type string (e.g. `'user'`, `'project'`)
- `schema`: Integer version — **must be incremented whenever the document shape changes**

Document TypeScript interfaces extend `BaseDocument` from `server/database/couchdb.ts` and live in `types/`. All DB operations go through `CouchDBConnector` (`couchDB`) in `server/database/couchdb.ts`, with domain-specific service classes (e.g. `UserService` in `server/crud/users.server.ts`) on top.

Never build a `Display*` object by spreading a stored one (`{ ...rest }`): typecheck accepts the extra properties, so internal fields and document ids reach the client. List the fields.

### Inventory statuses

`schemas/inventory/metadata.ts` is the only place that defines what a status or action means. Details: `docs/inventory.md`, "Item Status Lifecycle". Pitfalls:

- Never compare status strings to decide what is possible (`status !== 'lost'`): typecheck cannot catch the case a new status adds. Use `isPlacedStatus`, `placementActionFor`, `isRelocatingAction`, `requiresLogComment`, `statusFromAction` and `allowedActionsForStatus`.
- A new status also needs its place in `UNPLACED_STATUSES` (if it is not stored), the `capacity_by_accepted_category` view (which repeats the statuses that cannot be a destination; apply with `pnpm db:views`), the barcode scan resolver and `getUnplacedNotice`.

### Inventory grid occupancy

Grid containers expose their exact occupied cells through `getGridOccupancy` (`InventoryCapacityGrid` + `INVENTORY_CONTAINERS_QUERY_KEYS.occupancy(slug)`). Pitfalls:

- Any mutation that moves, creates, locates, deletes or vacates a child of a grid container must invalidate the occupancy key for **both** the old and the new parent. Optimistic updates do not cover it.
- `gridLabel` in `app/utils/inventory/grid.ts` must match `deriveGridLabel` in `server/crud/inventory/grid.server.ts` (positions are 1-based; `L2-` prefix above level 1).
- Drag and drop uses pointer events (`app/composables/useGridDrag.ts`), not HTML5 DnD, so it works on touch. A same-parent move needs an explicit new `position`.

### Tasks and reservations

Task steps, activations and inventory holds interact; see `docs/tasks-and-reservations.md`. Pitfalls:

- The step document is the only source of step state. Activation state is derived via `refreshActivationState`; its manifest is an immutable snapshot. Never write step state elsewhere, or the copies drift apart.
- Claim identity is (activation, step). Grid-cell and capacity claims are excluded only for the step that owns them; a target hold is shared by all steps of one activation via `stepIds`. Otherwise two steps can take the same slot.
- Code that places inventory must be hold-aware: use `findFirstFreeUnheldGridSlot` / `allocatableCount` / `allocatableGridSlots` and pass `executionAllowance(execution)` through the occupancy adjusters. Never release a reservation before the write it protects has committed, or another request can take the slot.
- A read that reports free space must subtract live claims (`reservedSlotCount`, `allocatableCount`, `allocatableGridSlots`): the `stored` counters and the `capacity_by_accepted_category` / `grid_occupancy` views know physical occupancy only. Show reservations without naming the task.
- Deleting inventory is never blocked by task state. Delete paths call `invalidateStepsAfterDelete`, which cancels the referring steps and their dependents. Claims only block occupying a slot.
- Cancelling an activation returns unperformed steps to `planned` and lists them in the activation's `releasedStepIds`; the manifest is never edited. Read an activation's steps through `activationMembers` / `isActivationMember` (`server/crud/tasks/stepState.server.ts`), not `manifest`: a released step may belong to another activation by now.
- Operation documents have the id `task-op:<operationId>`, so a workflow body must be resume-safe. Physical actions are deduplicated by the inventory action receipt (activation + step), not by operation id.
- `server/crud/inventory` must not import the task services. It may import `server/crud/tasks/invalidation.server.ts`, which (with `stepState.server.ts`) avoids importing the inventory services; this prevents import cycles.
- Permission checks for tasks belong in `server/auth/taskPolicy.ts`, not inline in services. This includes activation state rules: `activationActionsFor` offers actions from the same refusals the services throw, so a state check written inline makes the offered actions wrong.
- A step is confirmable only when `unmetPrerequisite` (`stepState.server.ts`) returns null; use it for any new prerequisite check.
- While a tab plans a task (`usePlanningSession`), `app/plugins/trpc.ts` refuses `inventory.*` mutations except `applyBarcodeScan`. A new inventory write control has to plan a step (build it in `app/utils/tasks/planning.ts`; new objects go through `planNewObject()`, destination lists through `useItemMoveTargets` / `useContainerMoveTargets`) or be disabled in planning mode (wrap the whole dialog, drawer or button in `TaskPlanningLock`; do not hide it). Read the session with `readPlanningSession()` outside components.
- A task's project links (`tasks.linkProject` / `unlinkProject`) are not inventory writes: do not wrap them in `TaskPlanningLock` (`ProjectRefCard` takes `:lock-while-planning="false"`). They are independent of inventory project links, and `TaskDocument.projectRefs` is a `DocumentReference[]` list, not a `DocumentReferenceMap`.
- Narrow inventory step payloads with `hasDestination(payload)` (`stepState.server.ts`), never by listing actions.
- `DisplayTaskStep.actions` is only attached by the step list and step mutations. A response that overwrites cached planned steps without it removes their controls.
- `activate` and `activations.preview` share one evaluation, `evaluateActivation` (`server/crud/tasks/activationPlan.server.ts`). Add activation checks there, and claim rules as the refusal functions in `reservations.server.ts`; a check in `activate` alone makes the preview lie.
- Activation checks statuses as they would be after the earlier selected steps (`checkStatuses`). Steps with `followUpOf` are activated with their origin; "mark the rest done" must leave them out.
- Task enums and procedure inputs are defined once, as Zod schemas in `schemas/tasks/`. Their types are `z.infer` (re-exported from `types/productivity.ts`); never add a parallel union or input interface. Only stored documents, `Display*` projections and backend-internal enums stay static.
- The task wire format addresses inventory by kind + slug and projects by LIMS project id. Only `server/crud/tasks/references.server.ts` turns them into stored references; services take the inferred schema types.
- Task procedures use `taskProcedure` (`server/trpc/routers/tasks/procedure.ts`), which maps domain errors to tRPC codes by error `name`. A new domain error class needs a `name` and an entry there, or it surfaces as a 500.
- Client cache: task queries and mutations live in `app/utils/queries/tasks/` and `app/utils/mutations/tasks/` and share one key factory, `TASKS_QUERY_KEYS`. Step and activation mutations must invalidate `detail(slug)` and `lists()` themselves, because a task's progress and status come from its steps and key invalidation only cascades downward.
- Task workflow mutations must refresh inventory caches through the helpers in `app/utils/mutations/tasks/cache.ts`: `invalidateHoldSensitive` after activate or skip, and `invalidatePhysical` after confirm, record, cancel or reconcile. In the other direction, inventory delete mutations must invalidate `TASKS_QUERY_KEYS.root`.
- Workflow mutations are deliberately not optimistic, unlike the general rule. The wrapper generates the `operationId` before `mutate`, so a retry after a network failure must resend the same variables, `operationId` included. Dialogs await the `…Async` wrappers (the raw `mutateAsync` is not exposed because it would skip the `operationId`) and take the id from `useOperationId`, which keeps it for an unchanged request.
- `/scan` Plans keeps unrecorded ticks in `localStorage` (`useActivationDrafts`): keyed by activation id and version, pruned only against a fresh server list, cleared by `plugins/shared-device.client.ts` when nobody is logged in, with the unanswered attempt's `operationId` stored alongside. Bench buttons must be safe from a keyboard-wedge scanner (`@mousedown.prevent`, ignore `event.detail === 0`).
- Destination overrides at activation offer stored destinations only (`liveMoveTargetsQuery`), never `planningMoveTargets`. The preview query sits under `detail(slug)`, so `DialogTaskActivate` disables it while activating.

### Temperature category pitfalls

On update, `temperatureCategory: undefined` means "untouched" and `null` means "unset". Edit forms must send `null` to clear it (a bare `undefined` is dropped by JSON and the clear is silently lost). Use `app/components/form/FormFieldTemperature.vue` rather than a hand-rolled select. Details: `docs/inventory.md`, section 12.

### Data migration pitfalls (Plate Juggler import)

- `scripts/sql-import/migrate.ts` is the only code that writes imported data. Placed plates go through `ItemService.createItem`; disposed and consigned plates are patched directly. Do not add a second import path that bypasses the capacity counters.
- Every imported item carries `metadata.import.source = 'plate_juggler'`. `--force` relies on it to find unparented plates, so never strip or rename it.
- Services silently drop unknown project ids; the script's preflight is what makes a missing project fatal. Tests must stub the project lookup (`findProjects`) and never write to the projects database.
- Details: `docs/data-migration.md`.

### Lab registration (`/register`) pitfalls

- `app/pages/register.vue` is the bench-side, scan-first counterpart to `/inventory/items/add`. Keep it minimal: only mandatory fields belong there, optional details stay in the desk stepper.
- The plate label convention (`P` + 3-6 digits + `P` + 1-3 digits, `schemas/inventory/plateLabel.ts`) only presets the item type and project link on the client. Never reject or special-case a label on the server because it does not match; uniqueness, capacity and project existence stay server rules.
- The scanned label is both name and barcode, so the number of scans is the batch size (single item: `createItem`, two or more: `createItemBatch`). Share row logic through `useBatchLabelRows` instead of copying it from the stepper.

### Project search pitfalls (Meilisearch)

- There are **two** project indexes: `…__linked_projects` is link-scoped (only projects with inventory links; used by `/inventory/search`), `…__project_catalog` holds all projects (used by `/projects`). Do not widen the first one.
- Project status = `project/summary` **view key** (`open` iff LIMS-sourced without `close_date`), not `status_fields.status`.
- Never use `include_docs` to bulk-read the projects DB (project docs embed all samples). Page the `summary` view instead.
- The projects DB is read-only except for the app-owned `_design/firn-projects` (`server/database/couchdb-views/firn-projects.json`). Do not write other documents there.
- `/projects` must keep working without Meilisearch: `projects.search` falls back to CouchDB (`source: 'couchdb'`). Keep both paths in sync when adding filters.
- `organism` is free text (sometimes paragraphs): keep it searchable only, never a filter/facet.
- Highlights use control-character markers (`SEARCH_HIGHLIGHT_PRE/POST`) rendered by `ProjectHighlightedText`, never `v-html`.

### Authentication

- **Google OAuth** is mandatory; users must have a `@scilifelab.se` email.
- **GitHub OAuth** is optional; links to the same Firn account.
- **Token auth** (`server/security/tokens.server.ts`) is for lab tablets and shared computers; tokens are user-issued and revocable.
- An unapproved or retired account must never be logged in: do not put `user` into its session (that is what `loggedIn` means). A new sign-up gets `registration` instead, which only serves the optional GitHub linking step.
- New users self-request access; an admin must approve them. `NUXT_SESSION_PASSWORD` (≥ 32 chars) seals session cookies and signs tokens — rotating it invalidates all sessions.
- Computers are shared: log users out with `useLogout()`, not `useUserSession().clear()` plus a client-side navigation, and keep logins full page loads. Both drop the previous user's cached data.
- Never log the `cookie` or `authorization` request headers.
- Check every redirect target taken from a request with `toLocalRedirect` (`server/security/redirects.server.ts`).

## Key Conventions

### Component Naming

Components are auto-imported by path. A component at `app/components/frontpage/Header.vue` is used as `<FrontpageHeader />`. The component's filename should match its full resolved name to avoid duplicate-name warnings.

Pages **must have a single root element** in `<template>` — multiple roots or a leading HTML comment will break client-side route transitions.

### UI Library (UnaUI)

All UnaUI components are prefixed with `N` (configured via `una: { prefix: 'N' }`): `NCard`, `NButton`, `NIcon`, `NInput`, `NSidebar`, etc. Icons use the `i-lucide-*` icon set (e.g. `i-lucide-user`, `i-lucide-calendar`).

**Read-only label/value display pattern** (cards, table expanded rows): group related facts under a caption (`UI_LABEL_STYLE` with a `border-b border-primary-200` underline) in a `<dl>`, one row per fact with a muted `<dt>` on the left and a medium-weight `<dd>` on the right. Use `<TableFactGroups>`.

**Form label style**: use the shared, auto-imported constant `UI_LABEL_STYLE` (`app/utils/ui.ts`), do not re-type the class string:

```vue
<NFormField label="Status" :una="{ formLabel: UI_LABEL_STYLE }" />
```

For descriptions also pass `formDescription: 'text-muted'`. (Older components still define a local `FORM_LABEL_STYLE` with `text-primary-400`; replace it with `UI_LABEL_STYLE` when you touch them.)

For **toggle controls and sliders**, use `NFormGroup` instead of `NFormField`:

```vue
<NFormGroup
  :label="toggleLabel"
  :una="{ formGroupLabel: FORM_LABEL_STYLE }"
>
  <NSwitch v-model="value" />
</NFormGroup>
```

> ⚠️ **Inside a `v-for`, never bind the default-slot input of `NFormGroup`/`NFormField` to the iteration variable.** Both components clone their default-slot vnodes inside a non-invalidating `computed`; with immutable updates (`rows.map(row => ({ ...row }))`) the captured `row` never mutates, so the input freezes at its old value while surrounding labels/messages keep updating. Bind to the live source instead: `:model-value="rows[index]?.capacity"`, not `row.capacity`. Props of `NFormGroup` itself (e.g. `:message`) may use `row`. Details: `docs/ui.md` → "Pitfall: stale inputs inside NFormGroup/NFormField default slots in a v-for".

> ⚠️ **`NDialog` open state uses `:open` / `@update:open`, NOT `v-model` / `:model-value` / `@update:model-value`.** `NDialog` wraps reka-ui `DialogRoot`, whose controlled prop is `open` (emit `update:open`); it also sets `inheritAttrs: false`, so a stray `:model-value` attr is silently dropped and `@update:model-value` is **never** emitted. Binding `:model-value="isOpen"` / `@update:model-value="onDialogOpenChange"` therefore leaves your local `isOpen` ref stuck at its initial value: the dialog still opens via its `#trigger`, but any logic that reads `isOpen` breaks — a Pinia Colada query gated on `enabled: isOpen.value` never fetches (renders an empty "nothing available" state), and a programmatic `isOpen.value = false` never closes the dialog. Correct usage: `<NDialog :open="isOpen" @update:open="onDialogOpenChange">` with `function onDialogOpenChange(open: boolean) { isOpen.value = open }`. Note the inner `NSelect`/input `@update:model-value` handlers are unrelated and correct — this rule is only about the `NDialog` root.

> ⚠️ **Business rules live on the server.** Whether something is allowed is decided in `server/auth/*Policy.ts` or the `server/crud/*` service. The client may hide or disable a control for better UX, but only to mirror a rule the server enforces. Never restrict something in the UI that the server would accept: add the server check (and its test) first. Better still, let the server say what is allowed so the client restates no rule: tasks carry `DisplayTask.actions` (built by `taskActionsFor` from the same rules the guards enforce), and `TaskToolbar` only renders it. Add new task actions there first. Example: the toolbar once derived them itself, and hid "Release" and "Cancel" in states where the API still accepted them. Tasks have no archived state: closed tasks are listed on `/tasks/archive` and their owner deletes them (`deletion.server.ts`); a task completes by itself (`completeTaskIfDone`), and cancelling it cancels its open steps.

> ⚠️ **Move-target listings must not be stricter than the move mutation.** The move dialogs list candidates via `getMoveTargets*` while the barcode scanner calls `moveItem`/`moveContainer` directly with no listing. Any rule that exists only in the listing (e.g. the former classification filter in `ItemService.getMoveTargetsForItems`) makes valid destinations unreachable from the UI while the scanner still succeeds. Put a rule in the mutation first; the listing may only mirror it or *sort* by preference, never exclude on it.

> ⚠️ **`NTable` shows only ten rows unless it gets a `pagination` prop.** Its default is `{ pageIndex: 0, pageSize: 10 }` and no pager appears on its own, so further rows vanish silently. Either render `NPagination` (see `TableActionLog.vue`) or pass a page size covering all rows (see `TableTaskSteps.vue`). Also set `row-id` when rows have no `id` field.

> ⚠️ **Do not combine `to` with a changing `:disabled` on `NButton` or `NLink`.** UnaUI (0.67.10) reads `disabled` only once when it renders a link, so it keeps its first value: a button that starts disabled while data loads can never be clicked. Use `@click="navigateTo(…)"` instead of `to`. Details: `docs/ui.md` → "Pitfall: a link button stays disabled".

**Table headers** have one look for every table. Pass the shared, auto-imported constants from `app/utils/ui.ts`, never a hand-written header class string:

```vue
<NTable :una="{ tableRoot: UI_TABLE_FRAME, tableHead: UI_TABLE_HEAD }" … />
```

A column with its own `meta.una` replaces the table's `una` for that header cell, so repeat `tableHead: UI_TABLE_HEAD` there.

Default card variant: `card="outline-gray"`. Badge variants for status: `solid-primary`, `solid-error`, `solid-success`, `solid-gray`, `solid-yellow`, `solid-indigo`. Use `badge="outline"` for neutral identifiers (IDs, codes). QC badges should use labels "Passed"/"Failed", not raw `true`/`false`.

**Section headings inside cards** (use `NSeparator` between logical sections):

```vue
<NSeparator class="my-4" />
<div class="flex items-center gap-2 mb-3">
  <NIcon name="i-lucide-clipboard-list" class="text-muted" />
  <h4 class="text-sm font-semibold">Section title</h4>
</div>
```

**Grid layout for fields** (responsive, used inside cards and expanded rows):

```vue
<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4 text-sm">
  <!-- label/value items -->
</div>
```

**Expanded table row container**: use `<TableExpandedPanel title subtitle to link-label>` with `<TableFactGroups>` or your own content inside, and give the table `tableBody: UI_TABLE_EXPANDABLE_BODY`. See `ProjectExpandedPanel.vue` and `InventoryItemExpandedPanel.vue`. Put extra buttons in its `#actions` slot and status badges in `#aside`; use `<TableFactGroup>` for a single captioned column, `<TableFactLine>` for a line of secondary facts and `<ProjectLinkChips>` for linked projects. Capacity shown to users comes from the capacity query, which counts reservations, never from the stored counters alone. Older tables still use a gray box with an 18px edge; do not copy that into new ones.

**Rounding floating-point numbers** for display (concentrations, volumes, amounts) — define per component:

```ts
function roundNum(val: unknown, decimals = 2): string {
  if (val == null) return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return String(val)
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(decimals)
}
```

**Icon context map** (use `i-lucide-*` consistently):

| Context | Icon |
|---------|------|
| Calendar / dates | `i-lucide-calendar`, `i-lucide-calendar-check`, `i-lucide-calendar-plus` |
| User / contact | `i-lucide-user`, `i-lucide-user-circle` |
| Email | `i-lucide-mail` |
| Building / affiliation | `i-lucide-building-2` |
| Samples / lab | `i-lucide-test-tubes`, `i-lucide-flask-conical` |
| DNA / genome | `i-lucide-dna` |
| Delivery | `i-lucide-truck` |
| Tokens / keys | `i-lucide-key-round` |
| Status flags | `i-lucide-lock-open`, `i-lucide-lock`, `i-lucide-play`, `i-lucide-clock`, `i-lucide-ban` |
| Links | `i-lucide-link`, `i-lucide-external-link` |

**Dynamic icon names and UnoCSS safelist**

If icon names are provided indirectly (for example from utility functions, computed maps, or TypeScript constants), UnoCSS may not always pick them up during class extraction. This can cause some `i-lucide-*` icons to render while others are missing even though the icon names are valid.

When adding or changing dynamic icon names, also add those exact `i-lucide-*` classes to `uno.config.ts` `safelist`.

Example sources that require this care:
- `app/utils/inventory/room.ts` (`getRoomInfoFields`, `ROOM_TYPE_BADGE_STYLES`)
- badge/card components that bind `:icon="field.icon"` or `:name="item.icon"`

**Class strings in `.ts` files and UnoCSS**

UnoCSS only scans `.vue` files for classes. A Tailwind-style class that appears only in a `.ts` string (for example in a new `.ts` helper passed to `:una`) is not generated (`app/utils/ui.ts` is the exception: its `@unocss-include` comment makes UnoCSS scan it), and the element renders unstyled with no error. Put the class string in the `.vue` file that uses it, or add the exact classes to `uno.config.ts` `safelist`. Classes that are also used literally in a template appear to work, which hides the problem.

**Dynamic badge colours and UnoCSS safelist**

> ⚠️ `NBadge` applies its colour variant as a `badge="solid-<color>"` **HTML attribute** (plus a static `class="badge"`), **not** a class. UnoCSS therefore styles it through **attributify** as `[badge~="solid-<color>"]`. This means safelisting the class form `badge-solid-<color>` is a **no-op** — it generates `.badge-solid-<color>`, a selector that never matches the rendered element. The correct safelist entry is the attributify form `'[badge~="solid-<color>"]'`.

Symptom: a badge's **icon renders but the colour is missing**. A colour appears to "work" only where the exact `solid-<color>` string also appears as a literal in a `.vue` file (the attributify / `@una-ui` vue-script extractor then generates the real `[badge~="solid-<color>"]` rule). A colour that lives **only** in a `.ts` map — e.g. `solid-emerald` / `solid-amber` in `FLAG_META` / `ACTION_TYPE_META` (`app/utils/inventory/actionLog.ts`), or a variant in `ROOM_TYPE_BADGE_STYLES` (`app/utils/inventory/room.ts`) — never gets an attribute rule and stays uncoloured. That is why some colours (`red`, `success`, `gray`, `indigo`, `yellow`) can work while others (`emerald`, `amber`) silently fail.

The same applies to `avatar=` and `btn=` variants. Removing the last literal use of a variant elsewhere silently unstyles every place that only computes it.

When a badge colour is bound dynamically (from a `.ts` map or a computed value) rather than written as a literal `badge="solid-<color>"` in a template, add its attributify form to the `safelist` in `uno.config.ts`:

```ts
'[badge~="solid-emerald"]',
'[badge~="solid-amber"]',
// ...one entry per dynamically-bound badge colour
```

Verify quickly with a UnoCSS generator over the real config: the generated CSS must contain `[badge~="solid-<color>"]{ … --una-brand … }` (the `--una-brand` var drives the badge text/icon colour via the base `badge` shortcut's `text-brand`). The details map (`badge-solid-<c>` → `bg-${c}-100 dark:bg-${c}-800 n-${c}-700 dark:n-${c}-200`) lives in the `@una-ui/preset` badge shortcuts. See `docs/debugging.md` → "A badge icon renders but its colour is missing".

> ⚠️ **Do not bind attributify sizes such as `:square="size"`.** `NAvatar` renders `square="7"` as an HTML attribute that UnoCSS only styles when the literal appears in a scanned template. A bound value gets no `width`/`height` rule of its own: the text fallback looks small, while an image renders at its natural size and covers its neighbours. It can appear to work if another loaded file happens to contain the same literal. Write the value literally, or safelist `'[square~="7"]'`.

> ⚠️ **Avoid dynamic `:una` object bindings for badge variants that include `dark:badge-solid*`.** Patterns like `:una="{ badgeDefaultVariant: cond ? 'badge-soft dark:badge-solid' : 'badge-soft-gray dark:badge-solid-gray' }"` can make UnoCSS over-tokenize compiled template fragments and emit bogus candidates (`badge-solid-},`, `badge-solid-absolute`, `badge-solid-User`, ...), which flood `pnpm build` with `[unocss] unmatched utility` warnings. Prefer static class strings on explicit `v-if`/`v-else` branches for these badges.

> ⚠️ **Keyboard-wedge barcode scanners press Enter after every code.** On any page that takes scanner input (e.g. `/scan`), a button that keeps focus after being tapped gets clicked by the next scan. Give such buttons `@mousedown.prevent` so they never take focus, refocus the reader input after each tap (`InventoryScanner` exposes `focus()`), and have destructive or committing handlers ignore keyboard clicks (`if (event.detail === 0) return`). Details: `docs/barcodesAndQRCodes.md` → "Scanner page".

> ⚠️ **Do not sort barcode scan-plan query keys.** A move/locate destination is the last location scanned, so `INVENTORY_BARCODE_QUERY_KEYS.scan(codes)` must keep scan order; a sorted key serves a cached plan with the wrong destination.

> ⚠️ **Bulk barcode issuing must never pass `replaceExisting`.** `assignBarcodes` (batch label printing) only issues codes for entities that have none; re-issuing invalidates a label already stuck on a freezer. Batch label sheets at 30 mm width have a ~0.19 mm module, so check print scale and scanner readability. Details: `docs/barcodesAndQRCodes.md` → "Batch label sheets".

**Lazy hydration** for below-the-fold components:

```vue
<LazyFrontpageFooter hydrate-on-visible />
```

### UI Style (look and feel)

Full guide: `docs/ui-style.md`. Short version for new or reworked pages:

- **Search/filter areas** use `<FilterBar>` (`#primary` slot for a search input, or `title`/`description`/`#actions` header for form-style filters). Do not wrap them in an `NCard`.
- **Headings**: `<PageSectionHeading>` (`variant="rule"` for "Results" lines, `variant="section"` for categories on calm pages, `variant="anchor"` with `icon` and `count` on pages full of tables and tiles). Cards and filter surfaces are titled with `<CardHeading>` (in `NCard`'s `#header` slot), not with `cardTitle` overrides. Dialogs use `<DialogHeading>` in `NDialog`'s `#header` slot (not the `title` prop), drawers start with `<DrawerHeading>` (icon, title, description; keeps the accessible title) and groups of fields in forms with `<FormSectionHeading>`; do not hand-build icon + `h4` rows. `CardHeading` has no margins of its own; pass `class="mt-8 mb-4"` unless the layout already spaces it. The display font (`font-display`, Alkatra) is only for page titles and section headings, never for names or data.
- **Page actions**: actions on what a detail page shows go in `<PageToolbar>` under the page title (closing actions in `#end`), not in a card footer (existing inventory pages are not migrated). An action that extends a list on the page (adding a task step) goes right below that list instead. Ask for confirmation with `<DialogConfirmAction>`.
- **Cards without a header** that carry the signature left edge use `<CardAccent>`. Do **not** put `border-l-8` on a bare `NCard`: Una drops the content's top padding when it expects a header, so the content touches the top edge.
- **Project numbers** (`P.Name_45_11`) are rendered with `<ProjectNumberCircles>` (always primary; they do not carry the project status). Project/entity names are regular font, `font-semibold text-primary-700 dark:text-primary-300`.
- **Colour**: `primary-700` only for structure and state (left edge, active chips, main action, links). Open = blue, closed = gray. Always pair state colour with text or an icon.
- **No layout jumps**: controls that appear conditionally (e.g. "Clear filters") stay in the layout and use `invisible`/`disabled`, they are not toggled with `v-if`.
- Toggle chips: `size="xs"`, `rounded-full`, `solid-primary` when active, `outline-gray` otherwise, with `:aria-pressed`.
- Class strings for dynamic UnoCSS classes must be literal or safelisted (see `uno.config.ts`).

### Custom Themes

When adding or renaming a custom color theme, update **all four** of these files consistently:
1. `app/config/theme.ts` — Define the palette and add name to `CUSTOM_PRIMARY_THEMES`
2. `uno.config.ts` — Add to `extendTheme` so UnoCSS utilities work
3. `app/composables/useFirnThemes.ts` — Add CSS var map and extend theme lists
4. `app/plugins/theme-custom.client.ts` — Apply CSS vars at runtime (missing this means the theme silently does nothing)

### REST API Routes (server/api/)

File name suffix determines the HTTP method: `hello.get.ts`, `hello.post.ts`, etc. Validate request bodies with Zod via `readValidatedBody(event, schema.parse)`. Schemas live in `schemas/`.

### Form Validation (VeeValidate)

All create/edit forms use **VeeValidate** with **Zod** schemas. Every form must follow this pattern:

```ts
import { toTypedSchema } from '@vee-validate/zod'
import { focusFirstFormFieldError } from '~/utils/inventory/rooms'

const formSchema = toTypedSchema(myZodSchema.omit({ id: true, rev: true }))

const { handleSubmit, validate, errors } = useForm({
  validationSchema: formSchema,
  initialValues: { /* ... */ }
})

const onSubmit = handleSubmit(async (values) => {
  // call tRPC mutation
})

async function onValidating() {
  await validate()
  await focusFirstFormFieldError(errors.value)  // scroll to first invalid field
  onSubmit()
}
```

Bind with `<form @submit.prevent="onValidating()">`. The `errors` object from `useForm()` **must** be destructured and passed to `focusFirstFormFieldError()` — omitting it means validation still blocks submission but the user sees no indication of which field failed.

### ESLint Style

Single quotes, no trailing commas (configured in `nuxt.config.ts` eslint stylistic settings).

## Environment Setup

> ⚠️ **Project reverse lookup (`by_project` view): key by the project document `_id`, not the LIMS `project_id`, and deduplicate rows by `_id`** (the view emits once per `projectRefs` entry). Use `ProjectLinkService` (`server/crud/inventory/projectLinks.server.ts`) rather than querying the view directly; batch link/unlink must run sequentially to avoid `_rev` conflicts. Details: `docs/inventory.md` §10.

Copy `.env.example` to `.env`. Required variables:

```
NUXT_SESSION_PASSWORD=        # ≥ 32 chars, seals sessions and tokens
NUXT_SESSION_SALT=
NUXT_OAUTH_GOOGLE_CLIENT_ID=
NUXT_OAUTH_GOOGLE_CLIENT_SECRET=
CLOUDANT_URL=                 # Default: http://localhost:5984
CLOUDANT_USERNAME=
CLOUDANT_PASSWORD=
CLOUDANT_DATABASE=            # Default: firn
```

For local HTTPS development, set `LOCALHOST_HTTPS_KEY` and `LOCALHOST_HTTPS_CERT` and use `pnpm dev-https`. See `docs/development-https.md`.
