/*
 * Step and activation state primitives.
 *
 * The step document is the single source of truth for a step's state. An activation's own state is
 * always DERIVED from its step documents (refreshActivationState) and never written from a stale
 * in-memory copy; the activation manifest is an immutable snapshot of what was activated. Ask
 * activationMembers, not the manifest, which steps an activation still has.
 *
 * This module deliberately depends only on the database, the reservation primitives and the shared
 * task helpers, never on the inventory or task services. That keeps it importable from both sides:
 * the task services use it to record outcomes, and the inventory services reach it (through
 * invalidation.server.ts) when a delete has to cancel task steps, without creating an import cycle.
 */
import { isRelocatingAction, type RelocatingAction } from '../../../schemas/inventory/metadata'
import { isLiveStepState, isOpenStepState, isTerminalStepState } from '../../../schemas/tasks/enums'
import { couchDB, isCouchConflict } from '../../database/couchdb'
import { isLiveActivation } from '../../auth/taskPolicy'
import type {
  TaskActivationDocument,
  TaskDocument,
  TaskActivationManifestEntry,
  TaskInventoryStepPayload,
  TaskStepDocument,
  TaskStepOutcome,
  TaskStepPayload,
  TaskStepState
} from '../../../types/productivity'
import {
  ReservationResourceMissingError,
  isReservationConflict,
  releaseParentClaimsForStep,
  releaseTargetHold
} from '../inventory/reservations.server'
import { TaskConflictError } from './common'

/* Every step document of a task, in checklist order. */
export async function loadStepsForTask(taskId: string): Promise<TaskStepDocument[]> {
  const rows = (await couchDB.queryView<[string, number], null, TaskStepDocument>('firn-tasks', 'steps_by_task', {
    startkey: [taskId, 0],
    endkey: [taskId, Number.MAX_SAFE_INTEGER],
    include_docs: true
  })).rows
  return rows
    .map(r => r.doc)
    .filter((d): d is TaskStepDocument => !!d && d.type === 'taskStep')
    .sort((a, b) => a.order - b.order)
}

/* Every activation document of a task. */
export async function loadActivationsForTask(taskId: string): Promise<TaskActivationDocument[]> {
  const rows = (await couchDB.queryView<[string, string], null, TaskActivationDocument>(
    'firn-tasks',
    'activations_by_task',
    { startkey: [taskId, ''], endkey: [taskId, '￰'], include_docs: true }
  )).rows
  return rows
    .map(r => r.doc)
    .filter((d): d is TaskActivationDocument => !!d && d.type === 'taskActivation')
}

export { isLiveStepState, isOpenStepState, isTerminalStepState }

/*
 * Mark an open task completed once its work is over: no step is open, no activation is live, and at
 * least one step was actually completed. A task whose steps were all skipped or cancelled (e.g. by
 * inventory deletion) stays open for its owner to cancel. Call after recording step outcomes. A
 * concurrent edit of the task (e.g. its title) is retried from a fresh read.
 */
export async function completeTaskIfDone(taskId: string): Promise<void> {
  const steps = await loadStepsForTask(taskId)
  if (steps.some(step => isOpenStepState(step.state))) return
  if (!steps.some(step => step.state === 'completed')) return
  if ((await loadActivationsForTask(taskId)).some(isLiveActivation)) return

  for (let attempt = 0; attempt < 3; attempt++) {
    const task = await couchDB.getDocument<TaskDocument>(taskId)
    if (!task || task.type !== 'task' || task.status !== 'open') return
    const now = new Date().toISOString()
    const updated: TaskDocument = {
      ...task,
      status: 'completed',
      completedAt: now,
      editVersion: task.editVersion + 1,
      updatedAt: now
    }
    try {
      await couchDB.updateDocument(task._id, updated, task._rev!)
      return
    }
    catch (error) {
      if (!isCouchConflict(error)) throw error
    }
  }
}

/* An inventory step that puts its target somewhere (move, locate, place). */
export type TaskRelocatingStepPayload = Extract<TaskInventoryStepPayload, { action: RelocatingAction }>

export function hasDestination(payload: TaskInventoryStepPayload): payload is TaskRelocatingStepPayload {
  return isRelocatingAction(payload.action)
}

/* Order step ids so each step follows its in-set prerequisites; checklist order breaks ties. */
export function orderStepsByDependency(stepIds: string[], stepById: Map<string, TaskStepDocument>): string[] {
  const inSet = new Set(stepIds)
  const byChecklist = (a: string, b: string) => (stepById.get(a)?.order ?? 0) - (stepById.get(b)?.order ?? 0)
  const ordered: string[] = []
  const placed = new Set<string>()
  const visiting = new Set<string>()

  const visit = (id: string): void => {
    if (placed.has(id) || visiting.has(id)) return
    visiting.add(id)
    const deps = (stepById.get(id)?.dependsOn ?? []).filter(dep => inSet.has(dep)).sort(byChecklist)
    for (const dep of deps) visit(dep)
    visiting.delete(id)
    placed.add(id)
    ordered.push(id)
  }

  for (const id of [...stepIds].sort(byChecklist)) visit(id)
  return ordered
}

/*
 * The manifest entries of the steps that still belong to an activation. A step released by a
 * cancellation stays in the manifest as a record, but its state is no longer this activation's
 * business: another activation may hold it by now.
 */
export function activationMembers(
  activation: Pick<TaskActivationDocument, 'manifest' | 'releasedStepIds'>
): TaskActivationManifestEntry[] {
  const released = new Set(activation.releasedStepIds)
  return activation.manifest.filter(entry => !released.has(entry.stepId))
}

export function isActivationMember(
  activation: Pick<TaskActivationDocument, 'manifest' | 'releasedStepIds'>,
  stepId: string
): boolean {
  return activationMembers(activation).some(entry => entry.stepId === stepId)
}

/*
 * The first prerequisite of a step within its activation that is not done, or null. A skipped
 * prerequisite was never physically performed, so it counts as not done. Prerequisites outside the
 * activation were completed when it was activated. The whole manifest on purpose, not just the
 * members: a prerequisite released by an interrupted cancellation has not been shown to be done.
 */
export function unmetPrerequisite(
  step: Pick<TaskStepDocument, 'dependsOn'>,
  activation: Pick<TaskActivationDocument, 'manifest'>,
  isDone: (stepId: string) => boolean
): string | null {
  return step.dependsOn.find(depId => activation.manifest.some(e => e.stepId === depId) && !isDone(depId)) ?? null
}

/*
 * Steps an activation recorded as released but that are still held on its behalf: an earlier
 * cancellation was interrupted. A step another activation holds by now is not its own any more.
 */
export async function unfinishedReleases(
  activation: TaskActivationDocument,
  stepById: Map<string, TaskStepDocument>
): Promise<TaskStepDocument[]> {
  const stillLive = (activation.releasedStepIds ?? [])
    .map(stepId => stepById.get(stepId))
    .filter((s): s is TaskStepDocument => !!s && isLiveStepState(s.state))
  if (stillLive.length === 0) return []
  const others = (await loadActivationsForTask(activation.task.id)).filter(other => other._id !== activation._id)
  return stillLive.filter(step => !others.some(other => isActivationMember(other, step.stepId)))
}

/* The payload frozen into the activation for this step (falls back to the step for safety). */
export function executablePayload(activation: TaskActivationDocument, step: TaskStepDocument): TaskStepPayload {
  return activation.manifest.find(entry => entry.stepId === step.stepId)?.snapshot ?? step.payload
}

/* Persist a step's state and outcome, retrying once on a concurrent edit. */
export async function writeStepOutcome(
  step: TaskStepDocument,
  state: TaskStepDocument['state'],
  outcome: TaskStepOutcome
): Promise<TaskStepDocument> {
  let current = step
  for (let attempt = 0; attempt < 2; attempt++) {
    const updated: TaskStepDocument = { ...current, state, outcome, updatedAt: new Date().toISOString() }
    try {
      const result = await couchDB.updateDocument(current._id, updated, current._rev!)
      return { ...updated, _id: result.id, _rev: result.rev }
    }
    catch (error) {
      if (!isCouchConflict(error)) throw error
      const fresh = await couchDB.getDocument<TaskStepDocument>(current._id)
      if (!fresh) throw new TaskConflictError('The step was removed during execution.')
      current = fresh
    }
  }
  throw new TaskConflictError('The step was modified concurrently during execution.')
}

/*
 * Return a step to the checklist as it was planned, with no outcome, retrying once on a concurrent
 * edit.
 */
export async function writeStepReleased(step: TaskStepDocument, payload: TaskStepPayload): Promise<TaskStepDocument> {
  let current = step
  for (let attempt = 0; attempt < 2; attempt++) {
    const updated: TaskStepDocument = {
      ...current,
      state: 'planned',
      payload,
      outcome: null,
      updatedAt: new Date().toISOString()
    }
    try {
      const result = await couchDB.updateDocument(current._id, updated, current._rev!)
      return { ...updated, _id: result.id, _rev: result.rev }
    }
    catch (error) {
      if (!isCouchConflict(error)) throw error
      const fresh = await couchDB.getDocument<TaskStepDocument>(current._id)
      if (!fresh) throw new TaskConflictError('The step was removed during cancellation.')
      current = fresh
    }
  }
  throw new TaskConflictError('The step was modified concurrently during cancellation.')
}

/* Run a hold release, treating a resource that no longer exists as already released. */
async function releaseIgnoringMissing(release: () => Promise<unknown>): Promise<void> {
  try {
    await release()
  }
  catch (error) {
    if (!(error instanceof ReservationResourceMissingError)) throw error
  }
}

/*
 * Idempotently release an inventory step's destination claim and its share of the target hold. A
 * target or destination that has since been deleted carries no hold any more and is skipped, and so
 * is a target another activation holds by now: a repeated release has nothing of its own left there.
 */
export async function releaseStepHolds(
  payload: TaskInventoryStepPayload,
  activationId: string,
  stepId: string,
  generation: number,
  operationId: string | null
): Promise<void> {
  if (hasDestination(payload)) {
    await releaseIgnoringMissing(() =>
      releaseParentClaimsForStep(payload.destination.parent.ref.id, { activationId, stepId })
    )
  }
  try {
    await releaseIgnoringMissing(() =>
      releaseTargetHold(payload.target.ref.id, { activationId, stepId, generation, operationId })
    )
  }
  catch (error) {
    if (!isReservationConflict(error)) throw error
  }
}

/*
 * Recompute an activation's state from the step documents of its members. Always starts from a fresh
 * read of the activation and its steps, so callers can never write back a stale copy. Marks the
 * reservation claims of terminal and released steps released and:
 *  - keeps `cancelled` once set;
 *  - is `needs_reconciliation` while any step is in that state;
 *  - becomes `finished` when every member step is terminal (`cancelled` when all were cancelled,
 *    or when `abandon` marks an explicit cancellation of the whole activation);
 *  - otherwise stays (or returns to) `active`.
 * Once the activation is closed, the task itself is completed if no work is left (completeTaskIfDone).
 */
export async function refreshActivationState(
  activationDocId: string,
  options: { abandon?: boolean } = {}
): Promise<TaskActivationDocument | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await couchDB.getDocument<TaskActivationDocument>(activationDocId)
    if (!current) return null
    const steps = await loadStepsForTask(current.task.id)
    const stateById = new Map(steps.map(s => [s.stepId, s.state]))
    // A step document that no longer exists holds nothing and counts as cancelled.
    const members = activationMembers(current)
    const states: TaskStepState[] = members.map(entry => stateById.get(entry.stepId) ?? 'cancelled')
    const settledIds = new Set([
      ...(current.releasedStepIds ?? []),
      ...members.filter((_, index) => isTerminalStepState(states[index]!)).map(entry => entry.stepId)
    ])

    const reservationManifest = current.reservationManifest.map(claim =>
      settledIds.has(claim.stepId) && claim.state !== 'released' ? { ...claim, state: 'released' as const } : claim
    )
    const claimsChanged = reservationManifest.some((claim, index) => claim !== current.reservationManifest[index])

    const allTerminal = states.every(isTerminalStepState)
    let state = current.state
    if (current.state !== 'cancelled') {
      if (states.includes('needs_reconciliation')) state = 'needs_reconciliation'
      else if (allTerminal) state = options.abandon || states.every(s => s === 'cancelled') ? 'cancelled' : 'finished'
      else if (current.state === 'needs_reconciliation') state = 'active'
    }
    const closed = state === 'finished' || state === 'cancelled'
    if (state === current.state && !claimsChanged) {
      // Also on a repeat: an earlier call may have been interrupted before completing the task.
      if (closed) await completeTaskIfDone(current.task.id)
      return current
    }

    const now = new Date().toISOString()
    const updated: TaskActivationDocument = {
      ...current,
      reservationManifest,
      state,
      finishedAt: closed ? (current.finishedAt ?? now) : null,
      updatedAt: now
    }
    try {
      const result = await couchDB.updateDocument(current._id, updated, current._rev!)
      // A closed activation may have carried the task's last open steps.
      if (closed) await completeTaskIfDone(current.task.id)
      return { ...updated, _rev: result.rev }
    }
    catch (error) {
      if (!isCouchConflict(error)) throw error
    }
  }
  throw new TaskConflictError('The activation was modified concurrently; retry the operation.')
}
