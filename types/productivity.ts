import type { BaseDocument } from '../server/database/couchdb'
import type { FirnUser, SerializedUserRef } from './auth'
import type { DocumentReference, TypedDocumentReference } from './references'
import type { InventoryStatusType } from '../schemas/inventory/metadata'
import type {
  DisplayTaskViewerRole,
  TaskAction,
  TaskActivationAction,
  TaskStepAction,
  TaskActivationInclusion,
  TaskActivationIssueKind,
  TaskActivationResolution,
  TaskActivationState,
  TaskRecordStepStatus,
  TaskExecutionSource,
  TaskImportance,
  TaskInventoryAction,
  TaskQuadrant,
  TaskReconcileResult,
  TaskStatus,
  TaskStepResult,
  TaskStepState,
  TaskUrgency,
  TaskVisibility
} from '../schemas/tasks/enums'
import type {
  Container,
  GridPosition,
  InventoryItem,
  Room,
  SerializedEntityRef,
  StorageEquipment
} from './inventory'

// =============================================================================================
// Productivity domain — Tasks, steps, activations, operations and expiry reminders
// =============================================================================================
//
// A *task* is a shareable aggregate of ordered *steps*. A step is either a free-text ToDo or a
// concrete inventory action (checkout/return/move/locate for containers and items, dispose for
// items only). Planning records intent; only explicit confirmation records physical execution in
// the inventory.
//
// Storage layout (all discriminators carry schema 1):
//   TaskDocument         (type: 'task')           — aggregate: sharing, visibility, priority, links
//   TaskStepDocument     (type: 'taskStep')       — one step, stored separately from its task
//   TaskActivationDocument (type: 'taskActivation')— a frozen, executor-owned, held work manifest
//   TaskOperationDocument  (type: 'taskOperation') — durable idempotency/recovery record
//   ExpiryReminderDocument (type: 'expiryReminder')— per-item disposal reminder state (later phase)
//
// Stored shapes always carry required server-owned fields (lifecycle state, versions, audit,
// reservation ownership) that the client wire/form shapes omit, so that raw wire-to-stored
// assignment fails typechecking. Never add a string index signature to any document type.
// =============================================================================================

// ---------------------------------------------------------------------------------------------
// Actors and provenance
// ---------------------------------------------------------------------------------------------

/*
 * The agent that created or manages a task. Human tasks carry a user reference; automated cleanup
 * tasks carry a system-source discriminator instead of a fabricated Firn user. The discriminated
 * `kind` prevents code from reading `.user` on a system actor.
 */
export type TaskActor
  = | { kind: 'user', user: TypedDocumentReference<FirnUser> }
    | { kind: 'system', source: string }

/* Client-safe projection of a TaskActor (never exposes a CouchDB _id). */
export type DisplayTaskActor
  = | { kind: 'user', user: SerializedUserRef }
    | { kind: 'system', source: string }

// ---------------------------------------------------------------------------------------------
// Client-facing enums
// ---------------------------------------------------------------------------------------------
//
// Defined once as Zod enums in schemas/tasks/enums.ts (the client needs their value lists at
// runtime) and re-exported here so type-only importers keep a single import site. Never add a
// parallel union to this file.

export type {
  DisplayTaskViewerRole,
  TaskAction,
  TaskActivationAction,
  TaskActivationInclusion,
  TaskActivationIssueKind,
  TaskActivationResolution,
  TaskActivationState,
  TaskRecordStepStatus,
  TaskExecutionSource,
  TaskImportance,
  TaskInventoryAction,
  TaskQuadrant,
  TaskReconcileResult,
  TaskStatus,
  TaskStepResult,
  TaskStepState,
  TaskUrgency,
  TaskVisibility
}

// ---------------------------------------------------------------------------------------------
// Step payloads
// ---------------------------------------------------------------------------------------------

/*
 * A frozen human-readable reference to an inventory object. `ref` is the authoritative internal
 * link (resolved by services); `slug`/`name`/`pathLabel` are display snapshots captured at
 * planning/activation time for paper output, never treated as object identity.
 */
export interface TaskInventoryObjectRef<TDoc extends BaseDocument = BaseDocument> {
  ref: TypedDocumentReference<TDoc>
  slug: string
  name: string
  /* Full human-readable source/destination path, e.g. "Freezer A › Rack F8 › Box 3". */
  pathLabel: string
}

/*
 * Destination for a move/locate step: a storage equipment or a container, never a room (rooms hold
 * equipment, not inventory, and carry no capacity to reserve). `position` is the exact grid cell for
 * grid-layout parents. It may be left null when planning, in which case a free cell is picked and
 * reserved at activation and recorded here; it stays null for count-based destinations.
 */
export interface TaskInventoryDestination {
  parent: TaskInventoryObjectRef<StorageEquipment | Container>
  position: GridPosition | null
}

/* Fields common to every inventory step payload. */
export interface TaskInventoryStepBase {
  kind: 'inventory'
  /* Lifecycle state the planner expects the target to be in; validated at activation. */
  expectedStatus: InventoryStatusType | null
  notes: string | null
}

/* Checkout has no destination; valid for both containers and items. */
export interface TaskInventoryCheckoutPayload extends TaskInventoryStepBase {
  action: 'checkout'
  targetKind: 'container' | 'item'
  target: TaskInventoryObjectRef<Container | InventoryItem>
}

/* Return has no destination; valid for both containers and items. */
export interface TaskInventoryReturnPayload extends TaskInventoryStepBase {
  action: 'return'
  targetKind: 'container' | 'item'
  target: TaskInventoryObjectRef<Container | InventoryItem>
}

/* Move requires a destination; valid for both containers and items. */
export interface TaskInventoryMovePayload extends TaskInventoryStepBase {
  action: 'move'
  targetKind: 'container' | 'item'
  target: TaskInventoryObjectRef<Container | InventoryItem>
  destination: TaskInventoryDestination
}

/* Locate (re-place a lost object) requires a destination; valid for containers and items. */
export interface TaskInventoryLocatePayload extends TaskInventoryStepBase {
  action: 'locate'
  targetKind: 'container' | 'item'
  target: TaskInventoryObjectRef<Container | InventoryItem>
  destination: TaskInventoryDestination
}

/* Place (store an expected object for the first time) requires a destination. */
export interface TaskInventoryPlacePayload extends TaskInventoryStepBase {
  action: 'place'
  targetKind: 'container' | 'item'
  target: TaskInventoryObjectRef<Container | InventoryItem>
  destination: TaskInventoryDestination
  /*
   * Placing an expected item is its arrival, but the date is unknown while planning: when set, the
   * recorded step stamps the item's arrival date from the reported time (Europe/Stockholm day).
   * Items only; containers have no arrival date.
   */
  stampArrivalDate: boolean
}

/* Consign has no destination; `notes` names the recipient. */
export interface TaskInventoryConsignPayload extends TaskInventoryStepBase {
  action: 'consign'
  targetKind: 'container' | 'item'
  target: TaskInventoryObjectRef<Container | InventoryItem>
}

/*
 * Dispose is item-only by construction: `targetKind` is fixed to 'item' and the target is an
 * InventoryItem, so an attempt to model container disposal fails typechecking. No destination.
 */
export interface TaskInventoryDisposePayload extends TaskInventoryStepBase {
  action: 'dispose'
  targetKind: 'item'
  target: TaskInventoryObjectRef<InventoryItem>
}

/*
 * Discriminated union of inventory step payloads. The `action` discriminant narrows both the
 * permitted target kind and whether a destination is present, so impossible action/target
 * combinations (e.g. `dispose` of a container, `move` without a destination) do not typecheck.
 */
export type TaskInventoryStepPayload
  = | TaskInventoryCheckoutPayload
    | TaskInventoryReturnPayload
    | TaskInventoryMovePayload
    | TaskInventoryLocatePayload
    | TaskInventoryPlacePayload
    | TaskInventoryConsignPayload
    | TaskInventoryDisposePayload

/* Free-text ToDo step, optionally annotated with contextual (non-reserving) references. */
export interface TaskTextStepPayload {
  kind: 'text'
  title: string
  body: string | null
  /* Optional inventory/project context; referencing an object never reserves it. */
  contextRefs: DocumentReference[] | null
}

/* A step is either a free-text ToDo or a concrete inventory action. */
export type TaskStepPayload = TaskTextStepPayload | TaskInventoryStepPayload

/*
 * Outcome recorded when a step is resolved. `performedAt` is the executor-reported occurrence time
 * (may be backdated for paper work); `recordedAt` is trusted server time of electronic
 * confirmation. `receiptLogRef` links the inventory action receipt appended to the target.
 */
export interface TaskStepOutcome {
  result: TaskStepResult
  performedBy: TypedDocumentReference<FirnUser> | null
  performedAt: string | null
  recordedAt: string
  source: TaskExecutionSource
  notes: string | null
  /* Idempotency key of the operation that produced this outcome. */
  operationId: string | null
  /* Reference to the inventory action-log receipt, when a physical change was recorded. */
  receiptLogRef: TypedDocumentReference | null
  failureReason: string | null
}

// ---------------------------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------------------------

/*
 * Automated cleanup scope. One current appendable cleanup task exists per scope; `generation`
 * advances when a scope's task is closed so overlapping workers do not reopen a finished task.
 */
export interface TaskCleanupScope {
  kind: 'equipment' | 'room' | 'unlocated'
  /* The storage equipment or room the scope groups by; null for the unlocated fallback. */
  ref: TypedDocumentReference<StorageEquipment | Room> | null
  generation: number
}

/*
 * Aggregate task document. Sharing, visibility, priority, due date and links live here; steps are
 * stored separately as TaskStepDocument so one colleague's edit or an appended expiry reminder
 * never rewrites the whole task. Derived counters (see DisplayTask.progress) are display data and
 * are never the source of execution truth.
 */
export interface TaskDocument extends BaseDocument {
  type: 'task'
  schema: 1
  /* Stable URL slug (public identity), not the CouchDB _id. */
  slug: string
  title: string
  description: string | null
  creator: TaskActor
  /* The sole agent permitted to manage sharing, visibility, ownership and structural edits. */
  managingOwner: TaskActor
  /* Colleagues who may claim, activate and execute eligible work. */
  responsibleUsers: TypedDocumentReference<FirnUser>[]
  /* Read-only members. */
  viewers: TypedDocumentReference<FirnUser>[]
  visibility: TaskVisibility
  status: TaskStatus
  importance: TaskImportance
  /* Optional calendar due date (ISO 8601 date, Europe/Stockholm interpreted). */
  dueDate: string | null
  /* Task-level project links, keyed by the external project document _id (deduplicated). */
  projectRefs: DocumentReference[] | null
  /* Task-level inventory context links; contextual only, they do not acquire holds. */
  inventoryRefs: TypedDocumentReference<Container | InventoryItem | StorageEquipment | Room>[] | null
  /* Present only for system-generated cleanup tasks. */
  cleanupScope: TaskCleanupScope | null
  /* Optimistic-concurrency counter for metadata/structural edits (distinct from _rev). */
  editVersion: number
  createdAt: string
  updatedAt: string
  completedAt: string | null
  /*
   * There is no archive: a closed task stays (listed on the Archive page) until its owner deletes it
   * with all its steps, activations and operations. Inventory keeps its own action log.
   */
  cancelledAt: string | null
}

/*
 * One step of a task, stored as its own document. A step belongs to exactly one task and carries
 * no sharing fields. `definitionVersion` increments on every edit to the planned definition so an
 * activation can detect a stale checklist; active executable definitions are never edited in place.
 */
export interface TaskStepDocument extends BaseDocument {
  type: 'taskStep'
  schema: 1
  /* Public stable step identifier, unique within its task. */
  stepId: string
  task: TypedDocumentReference<TaskDocument>
  /* Stable checklist display order; does not by itself enforce execution order. */
  order: number
  /* stepIds of prerequisites within the same task (validated acyclic). */
  dependsOn: string[]
  payload: TaskStepPayload
  state: TaskStepState
  definitionVersion: number
  /*
   * Set on a step the server added to follow up another one (the receipt of a consignment): it is
   * activated together with that step and only confirmed when explicitly selected.
   */
  followUpOf?: string
  outcome: TaskStepOutcome | null
  createdAt: string
  updatedAt: string
}

/* Kind of task-owned reservation claim recorded against an inventory resource document. */
export type TaskReservationKind = 'target' | 'capacity' | 'gridCell'

/* Durable lifecycle of a single reservation claim; supports idempotent consume/release. */
export type TaskReservationState = 'held' | 'consumed' | 'released'

/*
 * One task-owned hold recorded in an activation's reservation manifest. The authoritative
 * enforcement lives on the referenced resource document (arbitrated by its _rev via CAS); this
 * entry is the activation-side record used for recovery and release.
 */
export interface TaskReservationClaim {
  stepId: string
  /* The held resource. Never a room: rooms carry no capacity and are never a step target. */
  resource: TypedDocumentReference<Container | InventoryItem | StorageEquipment>
  claimKind: TaskReservationKind
  /* Exact cell for a gridCell claim; null otherwise. */
  position: GridPosition | null
  /* Fencing generation; a stale recovery worker cannot overwrite a newer generation. */
  generation: number
  state: TaskReservationState
}

/*
 * A step frozen into an activation. `snapshot` is the immutable executable payload at activation
 * time; `plannedPayload` is the step as it was planned, before activation filled in a reserved cell,
 * and is restored when a cancellation releases the step. `definitionVersion` pins which step
 * definition both were taken from. The entry is never rewritten and deliberately carries no state:
 * the step document is the only source of step state.
 */
export interface TaskActivationManifestEntry {
  stepId: string
  definitionVersion: number
  snapshot: TaskStepPayload
  plannedPayload?: TaskStepPayload
}

/* Who called an activation off, when and why. */
export interface TaskActivationCancellation {
  reason: string
  by: TypedDocumentReference<FirnUser>
  at: string
}

/* Provenance of a generated paper export; possession of paper is not electronic authorization. */
export interface TaskExportRecord {
  exportId: string
  activationVersion: number
  generatedAt: string
  generatedBy: TypedDocumentReference<FirnUser>
  format: 'pdf'
}

/*
 * A frozen, executor-owned unit of activated work. Holds begin at activation and persist until
 * completion, confirmed skip or explicit cancellation/reconciliation. Exactly one executor may
 * confirm its steps; `activationVersion` advances on handover and invalidates earlier exports.
 */
export interface TaskActivationDocument extends BaseDocument {
  type: 'taskActivation'
  schema: 1
  /* Public activation identity. */
  activationId: string
  task: TypedDocumentReference<TaskDocument>
  /* The sole colleague permitted to execute this activation's steps. */
  executor: TypedDocumentReference<FirnUser>
  state: TaskActivationState
  /* Advances on handover; earlier exports become invalid. */
  activationVersion: number
  manifest: TaskActivationManifestEntry[]
  reservationManifest: TaskReservationClaim[]
  /*
   * Manifest steps a cancellation returned to `planned`. They no longer belong to this activation,
   * and may by now belong to another one (see activationMembers in stepState.server.ts).
   */
  releasedStepIds?: string[]
  cancellation?: TaskActivationCancellation | null
  exports: TaskExportRecord[]
  createdAt: string
  updatedAt: string
  finishedAt: string | null
}

/* The multi-document workflow an operation record coordinates. */
export type TaskOperationKind
  = | 'activation'
    | 'confirm'
    | 'skip'
    | 'handover'
    | 'cancel'
    | 'reconcile'
    | 'record'
    | 'addNewObject'

/*
 * Durable operation state, mapping one-to-one onto what a retry does: `completed` replays the
 * stored result, `failed` runs the body again, `in_progress` is refused (or taken over once stale).
 * Reconciliation is never an operation state; it lives on the activation and its steps.
 */
export type TaskOperationState = 'in_progress' | 'completed' | 'failed'

/*
 * Durable record for a single multi-document workflow invocation. `operationId` is the caller's
 * stable idempotency key; `payloadFingerprint` binds that key to a specific request so a replay
 * with a different payload is rejected rather than silently reusing a prior result.
 *
 * It deliberately records no progress markers. A resumed body derives how far it got from the
 * documents it changes (inventory action receipt, hold ledger, step state), each written atomically
 * with its change. A marker written separately could lag behind reality after a crash.
 */
export interface TaskOperationDocument extends BaseDocument {
  type: 'taskOperation'
  schema: 1
  operationId: string
  kind: TaskOperationKind
  task: TypedDocumentReference<TaskDocument>
  activation: TypedDocumentReference<TaskActivationDocument> | null
  payloadFingerprint: string
  state: TaskOperationState
  /* Opaque serialized result returned to idempotent replays; null until the operation resolves. */
  result: string | null
  createdAt: string
  updatedAt: string
}

/* Lifecycle of a per-item expiry reminder occurrence. */
export type ExpiryReminderState = 'eligible' | 'planned' | 'snoozed' | 'resolved' | 'reconciled'

/* A snooze decision: defer the current reminder to a future date with a required reason. */
export interface ExpiryReminderSnooze {
  until: string
  reason: string
}

/*
 * Per-item disposal reminder state (implemented in the expiry phase). Deduplicated per item +
 * occurrence; an eligible expiry date produces a reminder, never an automatic status change or
 * disposal.
 */
export interface ExpiryReminderDocument extends BaseDocument {
  type: 'expiryReminder'
  schema: 1
  reminderId: string
  item: TypedDocumentReference<InventoryItem>
  /* Stable identity of this reminder occurrence (survives scope changes). */
  occurrenceId: string
  scope: TaskCleanupScope
  /* The preliminary disposal step currently representing this reminder, when one exists. */
  currentStep: TypedDocumentReference<TaskStepDocument> | null
  state: ExpiryReminderState
  snooze: ExpiryReminderSnooze | null
  createdAt: string
  updatedAt: string
}

// ---------------------------------------------------------------------------------------------
// Client-safe display projections
// ---------------------------------------------------------------------------------------------

/* Aggregated step-state counters for a task; derived, never authoritative. */
export interface TaskProgressSummary {
  total: number
  planned: number
  held: number
  executing: number
  completed: number
  skipped: number
  cancelled: number
  needsReconciliation: number
}

/* Client-safe inventory object reference (no CouchDB _id). */
export interface DisplayTaskInventoryObjectRef {
  entity: SerializedEntityRef
  pathLabel: string
}

/* Client-safe move/locate destination. */
export interface DisplayTaskInventoryDestination {
  parent: DisplayTaskInventoryObjectRef
  position: GridPosition | null
}

/* Client-safe inventory step payload (references enriched to SerializedEntityRef). */
export type DisplayTaskInventoryStepPayload = {
  kind: 'inventory'
  action: TaskInventoryAction
  targetKind: 'container' | 'item'
  target: DisplayTaskInventoryObjectRef
  destination: DisplayTaskInventoryDestination | null
  expectedStatus: InventoryStatusType | null
  notes: string | null
  /* A `place` step that stamps the item's arrival date when recorded; false for every other action. */
  stampArrivalDate: boolean
  /* Where the target sits right now, to fetch it from. Null once the step is resolved. */
  targetLocation: DisplayTaskTargetLocation | null
}

/* The container or equipment an object is in, and its grid cell there. */
export interface DisplayTaskTargetLocation {
  parent: SerializedEntityRef | null
  slot: string | null
}

/* Client-safe free-text step payload. */
export interface DisplayTaskTextStepPayload {
  kind: 'text'
  title: string
  body: string | null
  contextRefs: SerializedEntityRef[] | null
}

export type DisplayTaskStepPayload = DisplayTaskTextStepPayload | DisplayTaskInventoryStepPayload

/* Client-safe step outcome. */
export interface DisplayTaskStepOutcome {
  result: TaskStepResult
  performedBy: SerializedUserRef | null
  performedAt: string | null
  recordedAt: string
  source: TaskExecutionSource
  notes: string | null
  failureReason: string | null
}

/* Client-safe projection of a task step. */
export interface DisplayTaskStep {
  stepId: string
  order: number
  dependsOn: string[]
  payload: DisplayTaskStepPayload
  state: TaskStepState
  definitionVersion: number
  /* The step this one follows up (a receipt to-do); it is only recorded when someone says so. */
  followUpOf: string | null
  outcome: DisplayTaskStepOutcome | null
  /*
   * What the requesting user may do with the step. Absent means nothing is offered, as in the
   * responses of activation and execution, whose steps can no longer be changed.
   */
  actions?: TaskStepAllowedActions
  createdAt: string
  updatedAt: string
}

/* Only the offered actions are present. Decided by the server (server/auth/taskPolicy.ts). */
export type TaskStepAllowedActions = Partial<Record<TaskStepAction, TaskActionState>>

/* Only the offered actions are present. Decided by the server (server/auth/taskPolicy.ts). */
export type TaskActivationAllowedActions = Partial<Record<TaskActivationAction, TaskActionState>>

/* One of the requesting user's live activations, with enough of its task to list it. */
export interface DisplayMyTaskActivation extends DisplayTaskActivation {
  task: {
    title: string
    importance: TaskImportance
    dueDate: string | null
  }
}

/* An action the requesting user is offered on a task. */
export interface TaskActionState {
  /* Why the action is refused for the time being; null when it would be accepted now. */
  blockedReason: string | null
}

/* Only the offered actions are present. Decided by the server (server/auth/taskPolicy.ts). */
export type TaskAllowedActions = Partial<Record<TaskAction, TaskActionState>>

/* Client-safe projection of a task aggregate (no CouchDB _id, no raw user refs). */
export interface DisplayTask {
  slug: string
  title: string
  description: string | null
  creator: DisplayTaskActor
  managingOwner: DisplayTaskActor
  responsibleUsers: SerializedUserRef[]
  viewers: SerializedUserRef[]
  visibility: TaskVisibility
  status: TaskStatus
  importance: TaskImportance
  /* Computed, not stored: avoids a flag going stale overnight. */
  urgency: TaskUrgency
  /* Why the task is urgent: a near or missed due date, or an important task left undated for too long. */
  urgencyReason: 'deadline' | 'aged' | null
  quadrant: TaskQuadrant
  dueDate: string | null
  projectRefs: SerializedEntityRef[] | null
  inventoryRefs: SerializedEntityRef[] | null
  progress: TaskProgressSummary
  /* The requesting user's role, resolved server-side. */
  viewerRole: DisplayTaskViewerRole
  /* What the requesting user may do with the task. */
  actions: TaskAllowedActions
  editVersion: number
  createdAt: string
  updatedAt: string
  completedAt: string | null
  cancelledAt: string | null
}

/* Client-safe projection of an activation. */
export interface DisplayTaskActivation {
  activationId: string
  taskSlug: string
  executor: SerializedUserRef
  state: TaskActivationState
  activationVersion: number
  /* The steps that still belong to this activation, resolved or not. */
  steps: DisplayTaskStep[]
  /* Steps a cancellation returned to `planned`; read their state from the task's step list. */
  releasedStepIds: string[]
  /* What the requesting user may do with the activation (server/auth/taskPolicy.ts). */
  actions: TaskActivationAllowedActions
  createdAt: string
  updatedAt: string
  finishedAt: string | null
}

/* One reason a step cannot be activated as selected. */
export interface DisplayTaskActivationIssue {
  kind: TaskActivationIssueKind
  message: string
  resolutions: TaskActivationResolution[]
  /* Who holds a reserved target. The task holding it is never named: it may be private. */
  heldBy: SerializedUserRef | null
  /* A free cell of the same destination, for a requested cell that cannot be had. */
  suggestedCell: GridPosition | null
}

/* One step as an activation of the previewed selection would take it. */
export interface DisplayTaskActivationPreviewStep {
  stepId: string
  inclusion: TaskActivationInclusion
  /* Other included steps that fall away when this one is left out of the selection. */
  excludeWith: string[]
  /* Where the object would go, with overrides applied and a picked cell filled in. */
  destination: DisplayTaskInventoryDestination | null
  /* True when the destination's cell was picked by the server, not asked for. */
  cellPicked: boolean
  issues: DisplayTaskActivationIssue[]
}

export interface DisplayTaskActivationPreview {
  /* In checklist order. */
  steps: DisplayTaskActivationPreviewStep[]
  /* True when no step has an issue. */
  activatable: boolean
}

/* What became of each outcome of a recording, and the activation afterwards. */
export interface DisplayTaskRecordStepResult {
  stepId: string
  status: TaskRecordStepStatus
  message: string | null
}

export interface DisplayTaskRecordResult {
  activationId: string
  taskSlug: string
  results: DisplayTaskRecordStepResult[]
  activation: DisplayTaskActivation
}

// ---------------------------------------------------------------------------------------------
// DEPRECATED — legacy ToDo draft
// ---------------------------------------------------------------------------------------------
//
// The following types back the pre-tasks `todo_collection` draft. They remain only so existing
// consumers (`server/crud/productivity.server.ts`, legacy helpers in `server/crud/users.server.ts`
// and `FirnUser.todoDocuments`) keep compiling until they are migrated to the task model above.
// New services and APIs must not write through these shapes.

/** @deprecated Superseded by TaskStepState. */
export type TodoStatus = 'pending' | 'in_progress' | 'completed' | 'archived'

/** @deprecated Superseded by TaskStepDocument. */
export interface TodoItem {
  id: string
  title: string
  body?: string
  tags?: string[]
  dueDate?: string
  importance?: number
  status?: TodoStatus
  order?: number
  createdAt: string
  updatedAt?: string
  completedAt?: string
}

/** @deprecated Superseded by TaskDocument + TaskStepDocument. */
export interface TodoDocument extends BaseDocument {
  type: 'todo_collection'
  schema: 1
  owners: TypedDocumentReference<FirnUser>[]
  viewers: TypedDocumentReference<FirnUser>[]
  title: string
  description?: string
  items: TodoItem[]
  createdAt: string
  updatedAt: string
}
