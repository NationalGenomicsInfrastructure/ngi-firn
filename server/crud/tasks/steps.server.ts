/*
 * TaskStepService - actor-aware CRUD for the individually-stored steps of a task.
 *
 * Steps are separate documents so editing or appending one never rewrites the whole task. Steps
 * carry no sharing fields; authorization is derived from the parent task. Structural edits (add,
 * update, remove, reorder, set dependencies) follow server/auth/taskPolicy.ts: only the owner of an
 * unfinished task, and a single step only while it is still `planned`; an active
 * executable definition is never edited in place.
 *
 * Like the task service, these operations perform NO inventory mutation. Storing an inventory step
 * records intent only; it does not move, reserve, or otherwise touch the referenced objects. (A step
 * for an object that does not exist yet goes through plannedObjects.server.ts, which registers it.)
 */
import { DateTime } from 'luxon'

import { couchDB, generateCouchDocId } from '../../database/couchdb'
import type { FirnUser } from '../../../types/auth'
import type { Container, InventoryItem, Room, SerializedEntityRef, StorageEquipment } from '../../../types/inventory'
import type {
  DisplayTaskInventoryObjectRef,
  DisplayTaskStep,
  DisplayTaskTargetLocation,
  DisplayTaskStepPayload,
  TaskDocument,
  TaskInventoryObjectRef,
  TaskStepDocument,
  TaskStepPayload
} from '../../../types/productivity'
import type { StepDefinitionSchemaInput, StepPayloadInput } from '../../../schemas/tasks/steps'
import {
  assertCanPlanSteps,
  assertStepCanBeEdited,
  assertStepCanBeRemoved,
  stepActionsFor,
  stepsRemovedWith
} from '../../auth/taskPolicy'
import { resolveUserRefs } from '../users.server'
import { deriveGridLabel } from '../inventory/grid.server'
import {
  TaskNotFoundError,
  TaskValidationError
} from './common'
import { liveObjectRef, resolveStepPayload } from './references.server'
import { hasDestination, isOpenStepState } from './stepState.server'
import { TaskService, inventoryKind, refToEntityStub } from './tasks.server'

/*
 * A step definition in its stored form, after the submitted references were resolved (server
 * assigns id/order/state/version). Internal: clients submit StepDefinitionSchemaInput instead, and
 * system callers that already hold the inventory documents (e.g. expiry reminders) insert this.
 */
export interface StepDefinitionInput {
  payload: TaskStepPayload
  dependsOn?: string[]
  /* Steps added right after this one that depend on it (see TaskStepDocument.followUpOf). */
  followUps?: TaskStepPayload[]
}

function generateStepId(): string {
  return `stp_${DateTime.now().toMillis().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/* The to-do following a planned consignment: somebody has to hear that it arrived. */
function receiptFollowUp(payload: TaskStepPayload): TaskStepPayload[] {
  if (payload.kind !== 'inventory' || payload.action !== 'consign') return []
  const { ref, slug, name } = payload.target
  return [{
    kind: 'text',
    title: `Confirm receipt of "${name}"`,
    body: payload.notes,
    contextRefs: [{ ...ref, slug, name }]
  }]
}

/* The grid cell a step asks for, as a key; null when it names none. */
function requestedCell(payload: TaskStepPayload): string | null {
  if (payload.kind !== 'inventory' || !hasDestination(payload)) return null
  const { parent, position } = payload.destination
  return position ? `${parent.ref.id}:${position.level ?? 1}:${position.row}:${position.column}` : null
}

/*
 * Refuse a payload asking for a grid cell that another open step of the task already asks for: only
 * one of them could ever hold it. Different tasks may plan the same cell, since planning reserves
 * nothing; the second activation is refused.
 */
export function assertCellsUnplanned(others: TaskStepDocument[], payloads: TaskStepPayload[]): void {
  const taken = new Map<string, string>()
  others.forEach((step, index) => {
    const cell = isOpenStepState(step.state) ? requestedCell(step.payload) : null
    if (cell) taken.set(cell, `Step ${index + 1}`)
  })
  for (const payload of payloads) {
    const cell = requestedCell(payload)
    if (!cell || payload.kind !== 'inventory' || !hasDestination(payload)) continue
    const by = taken.get(cell)
    if (by) {
      const { parent, position } = payload.destination
      const slot = position!.label ?? deriveGridLabel(position!.row, position!.column, position!.level)
      throw new TaskValidationError(`${by} of this task already puts something into slot ${slot} of "${parent.name}". Choose another cell or remove that step.`)
    }
    taken.set(cell, 'Another new step')
  }
}

/*
 * The open steps that will store a container which is not stored yet (`place`, or `locate` for a
 * lost one), keyed by the container's document id.
 */
export function plannedPlacements(steps: Pick<TaskStepDocument, 'stepId' | 'state' | 'payload'>[]): Map<string, string> {
  const placements = new Map<string, string>()
  for (const { stepId, state, payload } of steps) {
    if (isOpenStepState(state)) recordPlacement(placements, stepId, payload)
  }
  return placements
}

function recordPlacement(placements: Map<string, string>, stepId: string, payload: TaskStepPayload): void {
  if (payload.kind !== 'inventory' || payload.targetKind !== 'container') return
  if (payload.action === 'place' || payload.action === 'locate') placements.set(payload.target.ref.id, stepId)
}

/* A step putting something into a container that another step stores first depends on that step. */
function withPlacementDependency(
  placements: Map<string, string>,
  payload: TaskStepPayload,
  dependsOn: string[]
): string[] {
  const placing = payload.kind === 'inventory' && hasDestination(payload)
    ? placements.get(payload.destination.parent.ref.id)
    : undefined
  return [...new Set(placing ? [...dependsOn, placing] : dependsOn)]
}

/*
 * Validate a prospective dependency graph: every dependency references a known step in the same
 * task, no step depends on itself, and the graph is acyclic. Throws TaskValidationError otherwise.
 */
function validateDependencyGraph(adjacency: Map<string, string[]>): void {
  for (const [stepId, deps] of adjacency) {
    for (const dep of deps) {
      if (dep === stepId) throw new TaskValidationError(`Step "${stepId}" cannot depend on itself.`)
      if (!adjacency.has(dep)) {
        throw new TaskValidationError(`Step "${stepId}" depends on unknown step "${dep}".`)
      }
    }
  }
  // Iterative DFS cycle detection with white/grey/black colouring.
  const WHITE = 0
  const GREY = 1
  const BLACK = 2
  const colour = new Map<string, number>()
  for (const id of adjacency.keys()) colour.set(id, WHITE)

  const dfs = (start: string): void => {
    const stack: Array<{ node: string, iter: number }> = [{ node: start, iter: 0 }]
    colour.set(start, GREY)
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!
      const deps = adjacency.get(frame.node) ?? []
      if (frame.iter < deps.length) {
        const next = deps[frame.iter]!
        frame.iter++
        const c = colour.get(next)
        if (c === GREY) throw new TaskValidationError('Step dependencies form a cycle.')
        if (c === WHITE) {
          colour.set(next, GREY)
          stack.push({ node: next, iter: 0 })
        }
      }
      else {
        colour.set(frame.node, BLACK)
        stack.pop()
      }
    }
  }
  for (const id of adjacency.keys()) {
    if (colour.get(id) === WHITE) dfs(id)
  }
}

export const TaskStepService = {
  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  async listSteps(actor: FirnUser, slug: string): Promise<DisplayTaskStep[]> {
    const task = await TaskService.requireReadableTask(actor, slug)
    const steps = await TaskService.getStepsForTask(task._id)
    return displayStepsWithActions(task, actor, steps, steps)
  },

  /* Project steps a mutation returned, with what the actor may now do with each of them. */
  async toDisplayStepsFor(actor: FirnUser, slug: string, changed: TaskStepDocument[]): Promise<DisplayTaskStep[]> {
    const task = await TaskService.requireReadableTask(actor, slug)
    return displayStepsWithActions(task, actor, changed, await TaskService.getStepsForTask(task._id))
  },

  async getStepDoc(taskId: string, stepId: string): Promise<TaskStepDocument | null> {
    const steps = await TaskService.getStepsForTask(taskId)
    return steps.find(s => s.stepId === stepId) ?? null
  },

  // -------------------------------------------------------------------------
  // Structural edits (owner-only; planned steps only)
  // -------------------------------------------------------------------------

  /* Append steps submitted by a client: resolve their references, then insert them. */
  async addSteps(actor: FirnUser, slug: string, definitions: StepDefinitionSchemaInput[]): Promise<TaskStepDocument[]> {
    const task = await TaskService.requireReadableTask(actor, slug)
    assertCanPlanSteps(task, actor)
    if (definitions.length === 0) return []

    const resolved: StepDefinitionInput[] = []
    for (const def of definitions) {
      const payload = await resolveStepPayload(def.payload)
      resolved.push({ payload, dependsOn: def.dependsOn, followUps: receiptFollowUp(payload) })
    }
    return TaskStepService.insertSteps(task, resolved)
  },

  /*
   * Insert steps in their stored form at the end of the checklist. Internal: performs no
   * authorization, so callers must have checked it (addSteps) or act as the system.
   */
  async insertSteps(task: TaskDocument, definitions: StepDefinitionInput[]): Promise<TaskStepDocument[]> {
    if (definitions.length === 0) return []
    const existing = await TaskService.getStepsForTask(task._id)
    const adjacency = new Map<string, string[]>()
    for (const step of existing) adjacency.set(step.stepId, step.dependsOn)

    const placements = plannedPlacements(existing)
    const now = DateTime.now().toISO()
    let order = existing.reduce((max, s) => Math.max(max, s.order), -1)
    const prepared: Array<Omit<TaskStepDocument, '_id' | '_rev'>> = []
    const prepare = (payload: TaskStepPayload, dependsOn: string[], followUpOf?: string): string => {
      const stepId = generateStepId()
      order += 1
      adjacency.set(stepId, dependsOn)
      prepared.push({
        type: 'taskStep',
        schema: 1,
        stepId,
        task: { db: 'firn', id: task._id, type: 'task' },
        order,
        dependsOn,
        payload,
        state: 'planned',
        definitionVersion: 1,
        ...(followUpOf && { followUpOf }),
        outcome: null,
        createdAt: now,
        updatedAt: now
      })
      return stepId
    }
    for (const def of definitions) {
      const stepId = prepare(def.payload, withPlacementDependency(placements, def.payload, def.dependsOn ?? []))
      recordPlacement(placements, stepId, def.payload)
      for (const followUp of def.followUps ?? []) prepare(followUp, [stepId], stepId)
    }
    // Validate the requested cells and the whole prospective graph before writing anything.
    assertCellsUnplanned(existing, definitions.map(def => def.payload))
    validateDependencyGraph(adjacency)

    const created: TaskStepDocument[] = []
    for (const doc of prepared) {
      const result = await couchDB.createDocument({ ...doc, _id: generateCouchDocId('task-step') })
      const readBack = await couchDB.getDocument<TaskStepDocument>(result.id)
      if (readBack) created.push(readBack)
    }
    return created
  },

  async updatePlannedStep(
    actor: FirnUser,
    slug: string,
    stepId: string,
    patch: { payload?: StepPayloadInput, dependsOn?: string[] }
  ): Promise<TaskStepDocument> {
    const task = await TaskService.requireReadableTask(actor, slug)
    assertCanPlanSteps(task, actor)
    const steps = await TaskService.getStepsForTask(task._id)
    const step = steps.find(s => s.stepId === stepId)
    if (!step) throw new TaskNotFoundError('Step not found.')
    assertStepCanBeEdited(step)

    const nextPayload = patch.payload ? await resolveStepPayload(patch.payload) : step.payload
    const nextDependsOn = withPlacementDependency(
      plannedPlacements(steps.filter(s => s.stepId !== stepId)),
      nextPayload,
      patch.dependsOn ?? step.dependsOn
    )
    // The edited step keeps its place in the list, so the others are numbered as the user sees them.
    if (patch.payload) {
      assertCellsUnplanned(steps.map(s => s.stepId === stepId ? { ...s, payload: { kind: 'text', title: '', body: null, contextRefs: null } } : s), [nextPayload])
    }

    const adjacency = new Map<string, string[]>()
    for (const s of steps) adjacency.set(s.stepId, s.stepId === stepId ? nextDependsOn : s.dependsOn)
    validateDependencyGraph(adjacency)

    const updated: TaskStepDocument = {
      ...step,
      payload: nextPayload,
      dependsOn: nextDependsOn,
      definitionVersion: step.definitionVersion + 1,
      updatedAt: DateTime.now().toISO()
    }
    const result = await couchDB.updateDocument(step._id, updated, step._rev)
    return { ...updated, _id: result.id, _rev: result.rev }
  },

  async setDependencies(actor: FirnUser, slug: string, stepId: string, dependsOn: string[]): Promise<TaskStepDocument> {
    return TaskStepService.updatePlannedStep(actor, slug, stepId, { dependsOn })
  },

  async removePlannedStep(actor: FirnUser, slug: string, stepId: string): Promise<void> {
    const task = await TaskService.requireReadableTask(actor, slug)
    assertCanPlanSteps(task, actor)
    const steps = await TaskService.getStepsForTask(task._id)
    const step = steps.find(s => s.stepId === stepId)
    if (!step) throw new TaskNotFoundError('Step not found.')
    assertStepCanBeRemoved(step, steps)
    // Follow-ups go first: if a delete fails, what remains is a step without its follow-up rather
    // than a follow-up to nothing.
    for (const removed of stepsRemovedWith(step, steps).reverse()) {
      await couchDB.deleteDocument(removed._id, removed._rev)
    }
  },

  async reorderSteps(actor: FirnUser, slug: string, orderedStepIds: string[]): Promise<TaskStepDocument[]> {
    const task = await TaskService.requireReadableTask(actor, slug)
    assertCanPlanSteps(task, actor)
    const steps = await TaskService.getStepsForTask(task._id)
    const byId = new Map(steps.map(s => [s.stepId, s]))
    if (orderedStepIds.length !== steps.length || !orderedStepIds.every(id => byId.has(id))) {
      throw new TaskValidationError('Reorder must list every step of the task exactly once.')
    }
    if (new Set(orderedStepIds).size !== orderedStepIds.length) {
      throw new TaskValidationError('Reorder contains duplicate step ids.')
    }
    const now = DateTime.now().toISO()
    const updated: TaskStepDocument[] = []
    for (let index = 0; index < orderedStepIds.length; index++) {
      const step = byId.get(orderedStepIds[index]!)!
      if (step.order === index) {
        updated.push(step)
        continue
      }
      const next: TaskStepDocument = { ...step, order: index, updatedAt: now }
      const result = await couchDB.updateDocument(step._id, next, step._rev)
      updated.push({ ...next, _id: result.id, _rev: result.rev })
    }
    return updated.sort((a, b) => a.order - b.order)
  },

  // -------------------------------------------------------------------------
  // Projection
  // -------------------------------------------------------------------------

  async toDisplayStep(step: TaskStepDocument): Promise<DisplayTaskStep> {
    // While a step is still open its objects may be renamed or moved (a reservation never blocks
    // that), so names and paths are resolved live. A resolved step keeps what was recorded.
    const open = isOpenStepState(step.state)
    const payload = projectPayload(
      open ? await withLiveRefs(step.payload) : step.payload,
      open && step.payload.kind === 'inventory' ? await currentLocation(step.payload.target.ref.id) : null
    )
    let outcome: DisplayTaskStep['outcome'] = null
    if (step.outcome) {
      const performedBy = step.outcome.performedBy
        ? (await resolveUserRefs([step.outcome.performedBy]))[0] ?? null
        : null
      outcome = {
        result: step.outcome.result,
        performedBy,
        performedAt: step.outcome.performedAt,
        recordedAt: step.outcome.recordedAt,
        source: step.outcome.source,
        notes: step.outcome.notes,
        failureReason: step.outcome.failureReason
      }
    }
    return {
      stepId: step.stepId,
      order: step.order,
      dependsOn: step.dependsOn,
      payload,
      state: step.state,
      definitionVersion: step.definitionVersion,
      followUpOf: step.followUpOf ?? null,
      outcome,
      createdAt: step.createdAt,
      updatedAt: step.updatedAt
    }
  },

  // Re-exported for callers that already hold a task document.
  _internal: { validateDependencyGraph }
}

/* Project steps with the actions offered on each; `siblings` are all steps of the task. */
function displayStepsWithActions(
  task: TaskDocument,
  actor: FirnUser,
  steps: TaskStepDocument[],
  siblings: TaskStepDocument[]
): Promise<DisplayTaskStep[]> {
  return Promise.all(steps.map(async step => ({
    ...await TaskStepService.toDisplayStep(step),
    actions: stepActionsFor(task, actor, step, siblings)
  })))
}

/* Where an object sits right now: its parent and, in a grid, its cell. Null once it is gone. */
async function currentLocation(documentId: string): Promise<DisplayTaskTargetLocation | null> {
  const doc = await couchDB.getDocument<Container | InventoryItem>(documentId)
  if (!doc) return null
  const position = doc.type === 'inventoryItem' ? doc.position : doc.positionParent
  const parent = doc.parent?.id ? await couchDB.getDocument<Container | StorageEquipment | Room>(doc.parent.id) : null
  return {
    parent: parent ? { slug: parent.slug, name: parent.name, kind: inventoryKind(parent.type) } : null,
    slot: position ? position.label ?? deriveGridLabel(position.row, position.column, position.level) : null
  }
}

/* A step payload with its inventory references refreshed from the current inventory. */
async function withLiveRefs(payload: TaskStepPayload): Promise<TaskStepPayload> {
  if (payload.kind !== 'inventory') return payload
  const target = await liveObjectRef(payload.target, false)
  if (hasDestination(payload)) {
    const parent = await liveObjectRef(payload.destination.parent, true)
    return { ...payload, target, destination: { ...payload.destination, parent } } as TaskStepPayload
  }
  return { ...payload, target } as TaskStepPayload
}

function objectRefToStub(ref: TaskInventoryObjectRef, kind: SerializedEntityRef['kind']): DisplayTaskInventoryObjectRef {
  return {
    entity: { slug: ref.slug, name: ref.name, kind },
    pathLabel: ref.pathLabel
  }
}

/* Project a stored step payload into its client-safe display form. */
function projectPayload(payload: TaskStepPayload, targetLocation: DisplayTaskTargetLocation | null): DisplayTaskStepPayload {
  if (payload.kind === 'text') {
    return {
      kind: 'text',
      title: payload.title,
      body: payload.body,
      contextRefs: payload.contextRefs
        ? payload.contextRefs.map(r => refToEntityStub(r, r.db === 'projects' || r.type === 'project' ? 'project' : inventoryKind(r.type)))
        : null
    }
  }
  const targetKind: SerializedEntityRef['kind'] = payload.targetKind === 'item' ? 'item' : 'container'
  const destination = hasDestination(payload)
    ? {
        parent: objectRefToStub(payload.destination.parent, destinationKind(payload.destination.parent.ref.type)),
        position: payload.destination.position
      }
    : null
  return {
    kind: 'inventory',
    action: payload.action,
    targetKind: payload.targetKind,
    target: objectRefToStub(payload.target, targetKind),
    destination,
    expectedStatus: payload.expectedStatus,
    notes: payload.notes,
    stampArrivalDate: payload.action === 'place' && payload.stampArrivalDate,
    targetLocation
  }
}

function destinationKind(type: string | undefined): SerializedEntityRef['kind'] {
  switch (type) {
    case 'storageEquipment': return 'equipment'
    case 'room': return 'room'
    case 'inventoryItem': return 'item'
    default: return 'container'
  }
}
