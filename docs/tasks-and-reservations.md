# Tasks and Reservations: Pitfalls

For the concepts, lifecycles and roles, read [tasks.md](tasks.md) first.

Tasks (`server/crud/tasks`) plan inventory work as steps. Activating a task places holds on the inventory objects the steps touch, and an executor then confirms the steps one by one. The reservation state lives on the inventory documents (`server/crud/inventory/reservations.server.ts`, `reservationState.ts`). These rules keep the two sides consistent. Each one exists because a review found a bug when it was ignored.

## One owner of step state

The step document is the only source of step state. An activation's state is derived from its step documents via `refreshActivationState`, and its manifest is an immutable snapshot taken at activation. Never write step state anywhere else, and never edit the manifest to reflect progress. A second copy of the state will drift from the first after the first failed write.

## Released steps leave the activation

Cancelling an activation returns the steps that were not carried out to `planned`, and another activation may take them afterwards. The old activation keeps them in its immutable manifest and lists them in `releasedStepIds`. Read the steps of an activation through `activationMembers` / `isActivationMember` (`stepState.server.ts`), never the manifest, or the old activation follows, reconciles or releases work that is no longer its own. The release is recorded on the activation before any step becomes `planned`, so a retried cancellation can finish what an interrupted one left held. A step whose target carries this activation's action receipt is never released, whatever was declared: the receipt names the activation, so a later one would apply the action again. `DisplayTaskActivation.steps` leaves released steps out, which also keeps `planned` steps without `actions` out of the client's steps cache.

## Preview and activation share one evaluation

`evaluateActivation` (`activationPlan.server.ts`) collects everything that stands in the way of a selection and returns the claims to take, each with its cell. `activate` throws on the first issue and acquires exactly those claims; `activations.preview` reports all of them and writes nothing. Add a check there, never in `activate` alone, or the preview calls a selection clean that then fails. A rule that guards a claim is a refusal function in `reservations.server.ts` (`targetHoldRefusal`, `gridCellRefusal`, `capacityRefusal`) used by both the acquire and the evaluation, which simulates the claims on copies of the parents so each step sees the earlier ones. Picked and suggested cells also avoid the cells that planned steps outside the selection ask for; a requested cell is judged against real claims only. A destination override replaces the payload before evaluation, so it passes the same checks, and is reverted with the rest of the plan on release (`plannedPayload`). Overrides bypass `insertSteps`, which is why a new parent must already be stored: nothing would add the dependency on its `place` step.

## Status is simulated at activation

`checkStatuses` (`activationPlan.server.ts`) walks the selected steps in execution order (`orderStepsByDependency`) and tracks each object's status with the shared rules of `schemas/inventory/metadata.ts`. Check new preconditions against that simulated status, not the stored one, or steps that build on each other cannot be activated together.

## Unrecorded ticks at the bench

The Plans tab of `/scan` keeps ticks in `localStorage` (`useActivationDrafts`) until they are recorded. Rules that keep them honest:

- A draft is keyed by activation id and `activationVersion`, so it does not follow work handed to someone else. The client knows no user id.
- `shared-device.client.ts` clears all drafts whenever nobody is logged in. Anything else kept on the device for a user belongs there too.
- Drafts are pruned only against a work list the server has just answered with, or a failed request would wipe them.
- The attempt (operation id and report time) is stored with the draft and resent unchanged while the ticks are unchanged, so a lost response is replayed. A new id would answer `already_resolved` for work that had in fact been recorded.
- A keyboard-wedge scanner types Enter into whatever has focus: bench buttons take no focus on tap and ignore clicks with `event.detail === 0`, the confirm button of the summary dialog included.

## Follow-up steps

A step with `followUpOf` (the receipt to-do of a consignment) is pulled into the activation of the step it follows, or the activation would finish before anyone heard from the recipient. `activations.record` only touches the steps it lists, so a client offering "mark the rest done" must leave steps with `followUpOf` (on `DisplayTaskStep`) out.

## Recording outcomes

`recordOutcomes` (`execution.server.ts`) refuses a contradictory request before writing, and confirms in dependency order afterwards. Both use `unmetPrerequisite` (`stepState.server.ts`), so what passes the first cannot fail the second. A retry must not be refused for what its first attempt achieved: resolved steps are not judged, and a step resolved under the derived `<operationId>:<stepId>` reports its result again.

## Activation actions

`DisplayTaskActivation.actions` comes from `activationActionsFor` (`taskPolicy.ts`), which reads the same refusals the services throw. Every response carrying an activation is therefore projected for the requesting user (`toDisplayActivation(activation, task, actor)`). `cancel` stays offered on a closed activation with unfinished releases, or nothing in the UI could clear those holds.

## Claim identity is (activation, step)

Parent-side claims (a grid cell, a capacity unit) are excluded from occupancy checks only for the exact step that owns them. Another step of the same activation must still see them as taken, otherwise two steps can end up in one cell. A target hold is the exception: it is shared by all steps of one activation via `stepIds`, because they act on the same object.

## Reserved space is not free space

A read that answers "how much room is there?" must subtract live parent-side claims, or it offers space that the write guards then refuse. Use `reservedSlotCount` (`reservationState.ts`), or `allocatableCount` / `allocatableGridSlots`. The stored `stored` counters and the `capacity_by_accepted_category` and `grid_occupancy` views know physical occupancy only. This covers accepted children (`free`, `reserved`), move targets, grid cells (`getGridCells` adds `reserved` entries) and the equipment display projection (`reserved` per capacity entry). Reservations are shown without naming a task. Planned steps of a task that is not activated reserve nothing.

Within one task, two open steps cannot ask for the same grid cell (`assertCellsUnplanned` in `steps.server.ts`, applied by `insertSteps` and on update), and the grids mark the cells the planned task targets (`plannedCells`). One consequence: while the step filling a cell is still open, the task cannot plan to empty that cell and fill it again.

**New objects.** `tasks.steps.addNewObject` (`plannedObjects.server.ts`) registers a container or item as expected and inserts its `place` step. The document id is derived from the `operationId`, so a run following an interrupted one reuses what exists, and the document is deleted when the step cannot be added. A container that is not stored yet can take planned content only in a task that is going to store it (`plannedPlacements`): `insertSteps` and step updates make such a step depend on the `place` or `locate` step, and `tasks.steps.planningMoveTargets` appends these containers to the inventory's move targets. The inventory knows nothing of either.

At activation, requested grid cells are claimed before cells are picked for steps that named none, so a position-less step cannot take a cell a later step asked for.

## Placement must be hold-aware

Any code that places inventory (create, move, locate, batch moves, auto-placement) must respect holds. Use `findFirstFreeUnheldGridSlot`, `allocatableCount` and `allocatableGridSlots`, and pass `executionAllowance(execution)` through the occupancy adjusters so a step can use its own claim. Never release a reservation before the write it protects has committed, or another request can take the slot in between.

## Deleting is never blocked by task state

Deleting inventory is not refused because a task refers to it. Every delete path calls `invalidateStepsAfterDelete`, which cancels the steps that refer to the deleted object and the steps depending on them, and releases their holds. Claims only block occupying a slot, not removing the object.

## Operations and resumability

Operation documents have the deterministic id `task-op:<operationId>`, which makes a retried request find the earlier run. A workflow body therefore has to be resume-safe: it can be entered again after a partial failure and must not repeat completed work. Physical actions are deduplicated by the inventory action receipt (activation + step), not by operation id.

An operation document has only three states: `completed` (a retry replays the stored result), `failed` (a retry runs the body again) and `in_progress` (a retry is refused until the run goes stale). It does not record progress markers. A resumed body works out how far it got from the documents it changes (receipt, hold ledger, step state), because each of those is written together with its change. A marker written in a separate step can fall behind after a crash. Reconciliation belongs to the activation and its steps, not to the operation.

## Schemas, wire format and the router

Task enums and procedure inputs are defined once, as Zod schemas in `schemas/tasks/`. TypeScript types are derived with `z.infer` and re-exported from `types/productivity.ts`, so never add a parallel union or input interface there. Stored documents, the `Display*` projections and enums the client never sees (operation, reservation and reminder states) remain static types, because nothing validates them.

The wire format uses public identifiers only: inventory by kind + slug, projects by LIMS project id, tasks by slug. `server/crud/tasks/references.server.ts` is the one place that resolves them to stored references and captures the display snapshot (name, path) of a planned step. Services take the inferred schema types. System callers that already hold stored payloads use `TaskStepService.insertSteps`.

The `tasks` tRPC router (`server/trpc/routers/tasks/`) builds on `taskProcedure`. It requires a signed-in Firn user and maps domain errors to tRPC codes by their `name`:

| Error | Code |
|---|---|
| `TaskNotFoundError` | `NOT_FOUND` |
| `AuthorizationError` | `NOT_FOUND`, so a private task never reveals that it exists |
| `ForbiddenError` | `FORBIDDEN` |
| `TaskValidationError` | `BAD_REQUEST` |
| `TaskConflictError`, `ReservationConflictError` | `CONFLICT` |

A new domain error class needs a `name` and an entry in that map, or it reaches the client as a 500.

## Client cache (Pinia Colada)

Task queries live in `app/utils/queries/tasks/` and task mutations in `app/utils/mutations/tasks/`. They mirror the router split and share one key factory, `TASKS_QUERY_KEYS`. All listings sit under `['tasks', 'list']`, and a task's steps and activations sit under its `detail(slug)` key. Invalidating a key refreshes the keys below it, but not the keys above it. A step or activation mutation must therefore invalidate `detail(slug)` and `lists()` itself (`invalidateTaskWork`), because a task's progress and status are derived from its steps.

Task work changes the inventory, so the workflow mutations refresh inventory caches through the helpers in `app/utils/mutations/tasks/cache.ts`:

- **Activate and skip** change holds only. `invalidateHoldSensitive` refreshes capacity, grid occupancy, move targets, accepted children and equipment details, all of which subtract or show held claims. Container and item details stay as they are, because their `Display*` types do not show holds.
- **Confirm, record, cancel and reconcile** record physical work. `invalidatePhysical` also refreshes item and container lists, details, action logs and the counts. A move's source parent is not in the step payload, so the item and container roots are refreshed whole.
- **Inventory deletes** go the other way. They cancel task steps on the server (`invalidateStepsAfterDelete`), so the item, container and equipment delete mutations invalidate `TASKS_QUERY_KEYS.root`.

Workflow mutations are not optimistic, unlike the general mutation rule. Showing a step as done before the server confirms it would mislead the person at the bench if the call then fails, for example with a reservation conflict. The cache is written from the response, and every workflow mutation refreshes in `onSettled`, even after an error, because a failed run may have completed part of its work. Only cheap planning edits are optimistic: task metadata, removing a planned step and reordering.

The mutation wrapper generates the `operationId` before calling `mutate`, so the id is part of the mutation `variables`. To retry after a network failure, resend the same variables with the same id. The server then replays the stored result instead of doing the work twice. Generating a new id on retry turns the retry into a new operation. Dialogs await the `…Async` wrappers (the raw `mutateAsync` is not exposed, as it would skip the id) and take the id from `useOperationId`, which keeps it while the request is unchanged.

Destination overrides at activation offer stored destinations only (`liveMoveTargetsQuery`), never `planningMoveTargets`. The preview query sits under `detail(slug)`, so `DialogTaskActivate` disables it while activating; otherwise the refresh after success shows every step as already active.

## Planning mode and the safety net

A tab plans a task while `PLANNING_SESSION_KEY` holds a session in `sessionStorage` (`app/utils/tasks/planningSession.ts`). The state and its actions are `usePlanningSession`, which holds it in a VueUse `useSessionStorage` ref shared through `createSharedComposable`. `plugins/shared-device.client.ts` ends the session whenever nobody is logged in, because lab computers are shared; logout paths need no extra call. The banner is `TaskPlanningBar`, rendered client-only in `layouts/private.vue`, and `pages/scan.vue` shows a notice instead because it has its own layout.

`app/plugins/trpc.ts` has a link that rejects every `inventory.*` mutation while a session exists, except `inventory.barcodes.applyBarcodeScan` (`/scan` is always live). Read the session through `readPlanningSession()` there, never through the composable: the link runs outside components. The move, locate/place and "Act" dialogs and the grid drag-and-drop confirmation plan instead: they build their steps with `app/utils/tasks/planning.ts` and submit them with `usePlanningSession().plan()`; the add item and add container steppers use `planNewObject()`. The destination lookups of the dialogs go through `useItemMoveTargets` / `useContainerMoveTargets`, which ask the task while planning. For rendering, ask `useIsPlanning()`, which stays false until mounted. A control that writes to the inventory must either plan its change as a step or be disabled while planning; the link only makes the omission fail instead of moving a sample. Disable with `TaskPlanningLock`, which keeps the control in place and explains why in a tooltip. Wrap a whole dialog or drawer, because tooltips inside a trigger slot do not show; drop `to` from a locked link button; keep `v-if` on the wrapper. Pages that only create rooms or equipment stay reachable, with `TaskPlanningNotice` and a disabled submit. A new inventory procedure is covered automatically as long as it lives under `inventory.`.

A task's own project links (`tasks.linkProject` / `tasks.unlinkProject`) are bookkeeping on the task, not inventory writes, so they stay usable while planning: `DialogTaskLinkProject` has no lock and `ProjectRefCard` takes `:lock-while-planning="false"`. They are independent of the project links of containers and items; neither side cascades to the other. `TaskDocument.projectRefs` is a plain `DocumentReference[]` (keyed by the `slug`, i.e. the LIMS project id), not the `DocumentReferenceMap` the inventory uses.

## Priority is computed, never stored

Importance is stored; urgency and the quadrant are derived on every read by `computeUrgency` / `computeQuadrant` in `server/crud/tasks/common.ts`. A task is urgent when its due date is overdue or within `TASK_URGENCY_HORIZON_WORKDAYS` (3, weekends skipped), or when an important task without a due date has gone `TASK_AGING_DAYS` (14) without an update (`updatedAt`, so touching a task resets the clock), so it cannot be overlooked (`urgencyReason: 'aged'`). Do not use step count as effort: one physical move is one step, so a 40-step cleanup can take minutes. The viewer role never changes the quadrant; it decides which list a task appears in.

## Module boundaries

Server modules under `server/crud/inventory` must not import the task services (`tasks.server.ts`, `steps.server.ts`, `execution.server.ts`, and so on). They may import `server/crud/tasks/invalidation.server.ts`. That module and `stepState.server.ts` deliberately avoid importing the inventory services, which is what keeps the dependency graph free of cycles. Keep it that way when adding imports to either, and never import `references.server.ts` from them, because it reads the inventory services.

## Authorization

Task permission rules live in `server/auth/taskPolicy.ts` and throw `ForbiddenError` (or `AuthorizationError` for read access). That includes what a task's state still allows: steps of a completed or cancelled task cannot be changed (`assertCanPlanSteps`, used by every step edit including reordering); only a draft can be published; a completed task cannot be cancelled; only a draft or a closed task can be deleted (`assertTaskCanBeDeleted`; an open one is cancelled first); and responsibility cannot be released on a closed (completed or cancelled) task. There is no archived state: deletion (`deletion.server.ts`) removes the task with its steps, activations, operation records and the objects it registered but never received. Repeating a transition the task has already made (publishing an open task, cancelling a cancelled one) returns it unchanged. The server is the only authority, and it also tells each user what it offers them: `DisplayTask.actions` holds the offered actions, each with a `blockedReason` while live work refuses it for the time being. `taskActionsFor` builds it from the same rules the `assert*` guards throw, so add or change a rule there and never restate it in the client. Steps work the same way: `DisplayTaskStep.actions` (`stepActionsFor`) says what can be edited or removed. It is only attached by the step list and the step mutations; a step without it, as returned by activation and execution, offers nothing. A new response that writes into the steps cache must either carry it or only contain steps that are no longer planned. Membership has one rule set too (`normalizeMembers`), applied on creation, sharing, claiming and ownership transfer: the owner is never also listed, and responsibility wins over viewing. Do not write inline `executor.id === actor._id` style checks in services; add or reuse a policy helper. Changing sharing or ownership is refused while it would leave the executor of an active activation without the right to execute it: hand the activation over or cancel it first.
