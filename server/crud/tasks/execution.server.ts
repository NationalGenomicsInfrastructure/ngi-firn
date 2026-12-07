/*
 * TaskExecutionService - confirmation, skipping and recording of an active activation's held work.
 *
 * Confirming a step performs the stored physical action through the ordinary inventory services,
 * writing through the activation's own holds, then records a durable step outcome. Skipping records
 * that the work was deliberately not carried out and leaves the inventory untouched. Only the
 * colleague who activated the work (the activation's sole executor) may confirm or skip its steps.
 *
 * CouchDB has no multi-document transaction, so each confirmation/skip is wrapped in a
 * TaskOperationDocument for idempotency. Because the underlying inventory mutations are NOT
 * individually idempotent, a confirmation resumes from the inventory action receipt: if the target
 * already carries a receipt stamped with this operationId, the physical action is known to have
 * committed and is not applied again. Matching the current status alone is never treated as proof.
 */
import { DateTime } from 'luxon'
import { couchDB } from '../../database/couchdb'
import type { FirnUser } from '../../../types/auth'
import type { Container, InventoryItem, StorageEquipment } from '../../../types/inventory'
import type { TypedDocumentReference } from '../../../types/references'
import type {
  DisplayTaskRecordResult,
  DisplayTaskRecordStepResult,
  DisplayTaskStep,
  TaskActivationDocument,
  TaskDocument,
  TaskExecutionSource,
  TaskInventoryStepPayload,
  TaskStepDocument,
  TaskStepOutcome,
  TaskStepResult
} from '../../../types/productivity'
import type {
  ConfirmStepSchemaInput,
  RecordOutcomesSchemaInput,
  SkipStepSchemaInput
} from '../../../schemas/tasks/execution'
import { assertCanExecuteTask, assertIsActivationExecutor, executionRefusal } from '../../auth/taskPolicy'
import { type InventoryExecutionContext, consumeTargetHold } from '../inventory/reservations.server'
import { ItemService } from '../inventory/items.server'
import { ContainerService } from '../inventory/containers.server'
import { toUserRef } from '../users.server'
import { TaskService } from './tasks.server'
import { TaskStepService } from './steps.server'
import { findActivation, toDisplayActivation } from './activation.server'
import { TASK_TIMEZONE, TaskNotFoundError, TaskValidationError } from './common'
import { runOperation } from './operations.server'
import { invalidateStepsForDeletedResource } from './invalidation.server'
import {
  executablePayload,
  hasDestination,
  isActivationMember,
  isTerminalStepState,
  orderStepsByDependency,
  refreshActivationState,
  releaseStepHolds,
  unmetPrerequisite,
  writeStepOutcome
} from './stepState.server'

// Re-exported for the recovery service, which shares these primitives.
export { executablePayload, refreshActivationState, releaseStepHolds, writeStepOutcome }

/* Confirm and skip share their request fields (schemas/tasks/execution.ts). */
type StepExecutionInputBase = ConfirmStepSchemaInput | SkipStepSchemaInput

export const TaskExecutionService = {
  /*
   * Confirm that a held step's physical work was carried out: apply the stored inventory action
   * through the executor's own holds, consume and release those holds, and record the outcome.
   */
  async confirmStep(actor: FirnUser, taskSlug: string, input: ConfirmStepSchemaInput): Promise<DisplayTaskStep> {
    const { task, activation, step } = await loadExecutionContext(actor, taskSlug, input)

    const taskRef: TypedDocumentReference<TaskDocument> = { db: 'firn', id: task._id, type: 'task' }
    const activationRef: TypedDocumentReference<TaskActivationDocument> = {
      db: 'firn',
      id: activation._id,
      type: 'taskActivation'
    }
    return runOperation<DisplayTaskStep>({
      operationId: input.operationId,
      kind: 'confirm',
      task: taskRef,
      activation: activationRef,
      payload: {
        taskId: task._id,
        activationId: activation.activationId,
        stepId: step.stepId,
        definitionVersion: step.definitionVersion,
        source: input.source
      },
      execute: () => confirm(actor, task, activation, step, input)
    })
  },

  /*
   * Record that a held step was deliberately not carried out. The inventory stays unchanged; the
   * step's holds are released. Skipping never moves, places or changes the lifecycle of any object.
   */
  async skipStep(actor: FirnUser, taskSlug: string, input: SkipStepSchemaInput): Promise<DisplayTaskStep> {
    const { task, activation, step } = await loadExecutionContext(actor, taskSlug, input)

    const taskRef: TypedDocumentReference<TaskDocument> = { db: 'firn', id: task._id, type: 'task' }
    const activationRef: TypedDocumentReference<TaskActivationDocument> = {
      db: 'firn',
      id: activation._id,
      type: 'taskActivation'
    }
    return runOperation<DisplayTaskStep>({
      operationId: input.operationId,
      kind: 'skip',
      task: taskRef,
      activation: activationRef,
      payload: {
        taskId: task._id,
        activationId: activation.activationId,
        stepId: step.stepId,
        definitionVersion: step.definitionVersion
      },
      execute: () => skip(actor, activation, step, input)
    })
  },

  /*
   * Record in one call what was done and what was skipped. A request that contradicts the
   * prerequisites is refused as a whole before anything is written: every step recorded as done needs
   * its prerequisites completed, or recorded as done with it. Skips are applied first, then the
   * confirmations in dependency order. A step whose execution fails is reported and does not abort
   * the rest; what depends on it is reported as blocked. Steps that are not listed stay held. Each
   * step runs under a derived per-step operation id, so a retried recording never applies physical
   * work twice.
   */
  async recordOutcomes(actor: FirnUser, taskSlug: string, input: RecordOutcomesSchemaInput): Promise<DisplayTaskRecordResult> {
    const { task, activation } = await loadActivationContext(actor, taskSlug, input.activationId)

    const taskRef: TypedDocumentReference<TaskDocument> = { db: 'firn', id: task._id, type: 'task' }
    const activationRef: TypedDocumentReference<TaskActivationDocument> = {
      db: 'firn',
      id: activation._id,
      type: 'taskActivation'
    }
    return runOperation<DisplayTaskRecordResult>({
      operationId: input.operationId,
      kind: 'record',
      task: taskRef,
      activation: activationRef,
      payload: {
        taskId: task._id,
        activationId: activation.activationId,
        source: input.source,
        reportedAt: input.reportedAt ?? null,
        outcomes: [...input.outcomes]
          .sort((a, b) => a.stepId.localeCompare(b.stepId))
          .map(({ stepId, result, notes }) => ({ stepId, result, notes: notes ?? null }))
      },
      execute: () => recordOutcomes(actor, task, activation.activationId, input),
      // A recording in which a step failed is not done: the same operationId must run again.
      isComplete: result => result.results.every(step => step.status !== 'failed' && step.status !== 'blocked')
    })
  }
}

/* Resolve and authorize the task and its activation before any mutation by its executor. */
async function loadActivationContext(
  actor: FirnUser,
  taskSlug: string,
  activationId: string
): Promise<{ task: TaskDocument, activation: TaskActivationDocument }> {
  const task = await TaskService.requireReadableTask(actor, taskSlug)
  assertCanExecuteTask(task, actor)

  const refusal = executionRefusal(task)
  if (refusal) throw new TaskValidationError(refusal)

  const activation = await findActivation(task._id, activationId)
  if (!activation) throw new TaskNotFoundError()
  if (activation.task.id !== task._id) throw new TaskValidationError('Activation does not belong to this task.')
  // `finished` is accepted so an idempotent retry of the request that resolved the last step (which
  // flips the activation to finished) can still reach runOperation's replay; the per-step state
  // guards prevent any real re-execution.
  if (activation.state !== 'active' && activation.state !== 'finished') {
    throw new TaskValidationError(`Activation is ${activation.state}; only an active activation can be executed.`)
  }
  assertIsActivationExecutor(activation, actor)
  return { task, activation }
}

interface ExecutionContext {
  task: TaskDocument
  activation: TaskActivationDocument
  step: TaskStepDocument
}

/* Resolve and authorize the task, its active activation and the held step before any mutation. */
async function loadExecutionContext(
  actor: FirnUser,
  taskSlug: string,
  input: StepExecutionInputBase
): Promise<ExecutionContext> {
  const { task, activation } = await loadActivationContext(actor, taskSlug, input.activationId)

  const steps = await TaskService.getStepsForTask(task._id)
  const step = steps.find(s => s.stepId === input.stepId)
  if (!step) throw new TaskValidationError(`Step ${input.stepId} does not belong to this task.`)
  if (!isActivationMember(activation, step.stepId)) {
    throw new TaskValidationError(`Step ${input.stepId} is not part of this activation.`)
  }

  return { task, activation, step }
}

/* Core confirmation: idempotent physical execution + hold consumption + outcome recording. */
async function confirm(
  actor: FirnUser,
  task: TaskDocument,
  activation: TaskActivationDocument,
  step: TaskStepDocument,
  input: ConfirmStepSchemaInput
): Promise<DisplayTaskStep> {
  if (step.state === 'completed' && step.outcome?.operationId === input.operationId) {
    return TaskStepService.toDisplayStep(step)
  }
  if (step.state !== 'held' && step.state !== 'executing') {
    throw new TaskValidationError(`Step ${step.stepId} is ${step.state} and cannot be confirmed.`)
  }
  await assertDependenciesResolved(step, activation)

  const now = new Date().toISOString()
  // Execute the definition frozen at activation, never a later edit of the step document.
  const payload = executablePayload(activation, step)

  if (payload.kind === 'text') {
    // A free-text ToDo has no physical target or hold; confirming simply records completion.
    const outcome = buildOutcome('completed', actor, input, now, null, null)
    const updatedStep = await writeStepOutcome(step, 'completed', outcome)
    await refreshActivationState(activation._id)
    return TaskStepService.toDisplayStep(updatedStep)
  }

  // Safety net: inventory deleted since activation cancels the step instead of failing its execution.
  const missingId = await firstMissingResource(payload)
  if (missingId) {
    await invalidateStepsForDeletedResource(missingId, actor)
    const cancelled = await couchDB.getDocument<TaskStepDocument>(step._id)
    return TaskStepService.toDisplayStep(cancelled ?? step)
  }

  const targetId = payload.target.ref.id
  await applyStepActionOnce(actor, task, activation, step.stepId, payload, input)

  const holdCtx = {
    activationId: activation.activationId,
    stepId: step.stepId,
    generation: activation.activationVersion,
    operationId: input.operationId
  }
  // The physical change is committed: only now give up the step's reservations. Consume the target
  // hold, then release the destination claim and this step's share of the target hold (all
  // idempotent). Had the action thrown above, every reservation would still be in place for a retry.
  await consumeTargetHold(targetId, holdCtx)
  await releaseStepHolds(payload, holdCtx.activationId, holdCtx.stepId, holdCtx.generation, holdCtx.operationId)

  const receiptRef: TypedDocumentReference = { db: 'firn', id: targetId, type: payload.target.ref.type }
  const outcome = buildOutcome('completed', actor, input, now, receiptRef, null)
  const updatedStep = await writeStepOutcome(step, 'completed', outcome)
  await refreshActivationState(activation._id)
  return TaskStepService.toDisplayStep(updatedStep)
}

/*
 * Apply a step's stored inventory action exactly once. Receipt-based: if this step of this activation
 * already stamped the target, the physical action committed on an earlier attempt and is not applied
 * again (the inventory services are not idempotent). The receipt is matched by activation and step,
 * not by operation id, so a retry under a NEW operation id cannot re-apply it either. Shared by
 * confirmation and by reconciliation of work declared physically done.
 */
export async function applyStepActionOnce(
  actor: FirnUser,
  task: TaskDocument,
  activation: TaskActivationDocument,
  stepId: string,
  payload: TaskInventoryStepPayload,
  input: { operationId: string, source: TaskExecutionSource, reportedAt?: string | null }
): Promise<void> {
  if (await targetHasReceipt(payload.target.ref.id, activation.activationId, stepId)) return
  await applyInventoryAction(payload, actor, {
    activationId: activation.activationId,
    stepId,
    operationId: input.operationId,
    reportedAt: input.reportedAt ?? null,
    source: input.source
  })
}

/* The id of the first inventory document a payload refers to that no longer exists, or null. */
export { firstMissingResource }

/* Core skip: record a deliberate non-execution and release the step's own holds. */
async function skip(
  actor: FirnUser,
  activation: TaskActivationDocument,
  step: TaskStepDocument,
  input: SkipStepSchemaInput
): Promise<DisplayTaskStep> {
  if (step.state === 'skipped' && step.outcome?.operationId === input.operationId) {
    return TaskStepService.toDisplayStep(step)
  }
  if (step.state !== 'held' && step.state !== 'executing') {
    throw new TaskValidationError(`Step ${step.stepId} is ${step.state} and cannot be skipped.`)
  }

  const now = new Date().toISOString()
  const payload = executablePayload(activation, step)
  if (payload.kind === 'inventory') {
    await releaseStepHolds(payload, activation.activationId, step.stepId, activation.activationVersion, input.operationId)
  }

  const outcome = buildOutcome('skipped', actor, input, now, null, null)
  const updatedStep = await writeStepOutcome(step, 'skipped', outcome)
  await refreshActivationState(activation._id)
  return TaskStepService.toDisplayStep(updatedStep)
}

/* Core recording: check the outcomes against the prerequisites, then apply them one by one. */
async function recordOutcomes(
  actor: FirnUser,
  task: TaskDocument,
  activationId: string,
  input: RecordOutcomesSchemaInput
): Promise<DisplayTaskRecordResult> {
  // Re-read the activation after each step so dependency checks see prior outcomes.
  let activation = await findActivation(task._id, activationId)
  if (!activation) throw new TaskNotFoundError()

  const steps = await TaskService.getStepsForTask(task._id)
  const stepById = new Map(steps.map(s => [s.stepId, s]))
  assertOutcomesConsistent(activation, input.outcomes, stepById)

  const outcomeById = new Map(input.outcomes.map(outcome => [outcome.stepId, outcome]))
  const ordered = orderStepsByDependency([...outcomeById.keys()], stepById).map(stepId => outcomeById.get(stepId)!)
  // Skips first: they cannot fail for want of a prerequisite, and give up reservations early.
  ordered.sort((a, b) => Number(a.result === 'completed') - Number(b.result === 'completed'))

  const results: DisplayTaskRecordStepResult[] = []
  for (const { stepId, result, notes } of ordered) {
    const report = (status: DisplayTaskRecordStepResult['status'], message: string | null = null) =>
      results.push({ stepId, status, message })
    const step = stepById.get(stepId)
    if (!step) {
      report('failed', 'Step no longer exists.')
      continue
    }
    // Derived, deterministic per-step id: it marks what an earlier attempt of this request did.
    const operationId = `${input.operationId}:${stepId}`
    if (isTerminalStepState(step.state)) {
      if (step.outcome?.operationId === operationId) report(result)
      else report('already_resolved', `Step is ${step.state}.`)
      continue
    }
    if (result === 'completed') {
      const blockedBy = unmetPrerequisite(step, activation, id => stepById.get(id)?.state === 'completed')
      if (blockedBy) {
        report('blocked', `Waiting on prerequisite ${blockedBy}.`)
        continue
      }
    }

    const stepInput: ConfirmStepSchemaInput = {
      stepId,
      activationId,
      operationId,
      source: input.source,
      reportedAt: input.reportedAt ?? null,
      notes: notes ?? null
    }
    try {
      const recorded = result === 'completed'
        ? await confirm(actor, task, activation, step, stepInput)
        : await skip(actor, activation, step, stepInput)
      // Otherwise the safety net cancelled the step because its target or destination is gone.
      if (recorded.state === result) report(result)
      else report('failed', recorded.outcome?.notes ?? `Step is ${recorded.state}.`)
    }
    catch (error) {
      report('failed', error instanceof Error ? error.message : String(error))
    }

    const refreshed = await findActivation(task._id, activationId)
    if (refreshed) activation = refreshed
    const freshStep = await couchDB.getDocument<TaskStepDocument>(step._id)
    if (freshStep) stepById.set(stepId, freshStep)
  }

  return { activationId, taskSlug: task.slug, results, activation: await toDisplayActivation(activation, task, actor) }
}

/*
 * Refuse outcomes that cannot all be true: a foreign step, or a step recorded as done while a
 * prerequisite is neither completed nor recorded as done with it. Steps already resolved are not
 * judged, so a retry of a partly applied request passes.
 */
function assertOutcomesConsistent(
  activation: TaskActivationDocument,
  outcomes: RecordOutcomesSchemaInput['outcomes'],
  stepById: Map<string, TaskStepDocument>
): void {
  const done = new Set(outcomes.filter(o => o.result === 'completed').map(o => o.stepId))
  const isOpen = (stepId: string) => {
    const state = stepById.get(stepId)?.state
    return state === 'held' || state === 'executing'
  }
  for (const { stepId, result } of outcomes) {
    if (!isActivationMember(activation, stepId)) {
      throw new TaskValidationError(`Step ${stepId} is not part of this activation.`)
    }
    const step = stepById.get(stepId)
    if (result !== 'completed' || !step || !isOpen(stepId)) continue
    const unmet = unmetPrerequisite(step, activation, id =>
      stepById.get(id)?.state === 'completed' || (done.has(id) && isOpen(id)))
    if (unmet) {
      throw new TaskValidationError(
        `Step ${stepId} cannot be recorded as done: its prerequisite ${unmet} is neither completed nor recorded as done.`
      )
    }
  }
}

/*
 * A confirmation requires every prerequisite to have genuinely completed. A skipped prerequisite is
 * not treated as physically performed, so downstream confirmation is blocked for replan or skip.
 */
async function assertDependenciesResolved(step: TaskStepDocument, activation: TaskActivationDocument): Promise<void> {
  if (step.dependsOn.length === 0) return
  const steps = await TaskService.getStepsForTask(activation.task.id)
  const stateById = new Map(steps.map(s => [s.stepId, s.state]))
  const unmet = unmetPrerequisite(step, activation, id => stateById.get(id) === 'completed')
  if (unmet) {
    throw new TaskValidationError(
      `Prerequisite ${unmet} is ${stateById.get(unmet) ?? 'missing'}; complete it before confirming ${step.stepId}.`
    )
  }
}

/*
 * The current slug of an inventory document addressed by its stable id. Steps store a display slug
 * captured at planning time; a rename since then must not break execution, so the id is authoritative.
 */
async function currentSlug(id: string, label: string): Promise<string> {
  const doc = await couchDB.getDocument<Container | InventoryItem | StorageEquipment>(id)
  if (!doc) throw new TaskValidationError(`The ${label} of this step no longer exists in the inventory.`)
  return doc.slug
}

/* The id of the first inventory document (target, then destination) a payload refers to that is gone. */
async function firstMissingResource(payload: TaskInventoryStepPayload): Promise<string | null> {
  const ids = [payload.target.ref.id]
  if (hasDestination(payload)) ids.push(payload.destination.parent.ref.id)
  for (const id of ids) {
    if (!(await couchDB.getDocument(id))) return id
  }
  return null
}

/* The calendar day the executor reports the step happened (recording time if unreported). */
function arrivalDateOf(execution: InventoryExecutionContext): string {
  const reported = execution.reportedAt ? DateTime.fromISO(execution.reportedAt) : DateTime.now()
  return reported.setZone(TASK_TIMEZONE).toISODate()!
}

/* Dispatch the stored inventory action to the matching item/container service with execution context. */
async function applyInventoryAction(
  payload: TaskInventoryStepPayload,
  actor: FirnUser,
  execution: InventoryExecutionContext
): Promise<void> {
  const targetSlug = await currentSlug(payload.target.ref.id, 'target')
  const note = payload.notes ?? null

  if (hasDestination(payload)) {
    // The destination claim stays in place while the child is written: the inventory services let
    // this step (and only this step) pass its own reservation via the execution context. It is
    // released by the caller after the move has committed, so a failed move keeps its reservation.
    const parentSlug = await currentSlug(payload.destination.parent.ref.id, 'destination')
    const parentKind = destinationParentKind(payload.destination.parent.ref.type)
    const position = payload.destination.position ?? null
    if (payload.targetKind === 'item') {
      const moveInput = { itemSlug: [targetSlug], newParentSlug: parentSlug, newParentKind: parentKind, position, logComment: note }
      if (payload.action === 'move') await ItemService.moveItem(moveInput, actor, execution)
      else if (payload.action === 'locate') await ItemService.locateItem(moveInput, actor, execution)
      else {
        const arrivalDate = payload.stampArrivalDate ? arrivalDateOf(execution) : null
        await ItemService.placeItem({ ...moveInput, arrivalDate }, actor, execution)
      }
    }
    else {
      const moveInput = { containerSlug: [targetSlug], newParentSlug: parentSlug, newParentKind: parentKind, position, logComment: note }
      if (payload.action === 'move') await ContainerService.moveContainer(moveInput, actor, execution)
      else if (payload.action === 'locate') await ContainerService.locateContainer(moveInput, actor, execution)
      else await ContainerService.placeContainer(moveInput, actor, execution)
    }
    return
  }

  // checkout / return / consign / dispose are recorded through the alter service.
  if (payload.targetKind === 'item') {
    await ItemService.alterItem(
      { itemSlug: [targetSlug], performedAction: payload.action, logComment: note },
      actor,
      execution
    )
    return
  }
  await ContainerService.alterContainer(
    { containerSlug: [targetSlug], performedAction: payload.action, logComment: note },
    actor,
    execution
  )
}

function destinationParentKind(type: string | undefined): 'equipment' | 'container' {
  if (type === 'storageEquipment') return 'equipment'
  if (type === 'container') return 'container'
  throw new TaskValidationError('A move destination must be a storage equipment or a container.')
}

/* True when the target document already carries an action-log receipt for this activation's step. */
export async function targetHasReceipt(targetId: string, activationId: string, stepId: string): Promise<boolean> {
  const doc = await couchDB.getDocument<Container | InventoryItem>(targetId)
  if (!doc) return false
  return (doc.actionLog ?? []).some(
    entry => entry.linkedActivationId === activationId && entry.linkedStepId === stepId
  )
}

function buildOutcome(
  result: TaskStepResult,
  actor: FirnUser,
  input: StepExecutionInputBase,
  recordedAt: string,
  receiptLogRef: TypedDocumentReference | null,
  failureReason: string | null
): TaskStepOutcome {
  return {
    result,
    performedBy: toUserRef(actor),
    performedAt: input.reportedAt ?? recordedAt,
    recordedAt,
    source: input.source,
    notes: input.notes ?? null,
    operationId: input.operationId,
    receiptLogRef,
    failureReason
  }
}
