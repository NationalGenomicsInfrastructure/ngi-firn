/*
 * TaskRecoveryService - cancellation, handover and reconciliation of an activation.
 *
 * These are the deliberate, audited ways an activation's holds are released or transferred when the
 * ordinary confirm/skip flow is not enough:
 *  - cancelActivation: abandon an activation. The executor must declare, per still-held step, whether
 *    the physical work was already carried out. A step that was not performed loses its holds, returns
 *    to `planned` and leaves the activation; if anything was performed the activation enters
 *    needs_reconciliation and those holds are retained until explicitly reconciled. Never a blind
 *    deletion.
 *  - handover: the current executor passes an activation to another responsible colleague, advancing
 *    the activation version (invalidating earlier paper exports) and re-stamping the live holds.
 *  - reconcile: resolve a needs_reconciliation activation step by step. A step declared completed has
 *    its stored inventory action applied (so the record matches where the object physically is); a
 *    step declared skipped leaves the inventory untouched. Either way the retained holds are released.
 *
 * Every workflow is wrapped in a TaskOperationDocument so retries are idempotent. No automatic
 * timeout ever releases a physical hold; abandonment is always an explicit, recorded human action.
 */
import { couchDB, isCouchConflict } from '../../database/couchdb'
import type { FirnUser } from '../../../types/auth'
import type { TypedDocumentReference } from '../../../types/references'
import type {
  DisplayTaskActivation,
  TaskActivationDocument,
  TaskDocument,
  TaskStepDocument,
  TaskStepResult
} from '../../../types/productivity'
import type {
  CancelActivationSchemaInput,
  HandoverSchemaInput,
  ReconcileSchemaInput
} from '../../../schemas/tasks/execution'
import { assertCanRecoverActivation, assertIsActivationExecutor, canBeExecutor } from '../../auth/taskPolicy'
import { acquireTargetHold, consumeTargetHold, isReservationConflict } from '../inventory/reservations.server'
import { toUserRef } from '../users.server'
import { TaskService } from './tasks.server'
import { findActivation, toDisplayActivation } from './activation.server'
import {
  applyStepActionOnce,
  executablePayload,
  firstMissingResource,
  refreshActivationState,
  releaseStepHolds,
  targetHasReceipt,
  writeStepOutcome
} from './execution.server'
import { activationMembers, isActivationMember, loadActivationsForTask, writeStepReleased } from './stepState.server'
import { invalidateStepsForDeletedResource } from './invalidation.server'
import { TaskConflictError, TaskNotFoundError, TaskValidationError, resolveUsersByFirnIds } from './common'
import { runOperation } from './operations.server'

export const TaskRecoveryService = {
  /* Abandon an activation with an explicit per-step declaration of what physically happened. */
  async cancelActivation(actor: FirnUser, taskSlug: string, input: CancelActivationSchemaInput): Promise<DisplayTaskActivation> {
    const { task, activation } = await loadRecoveryContext(actor, taskSlug, input.activationId, { executorOrOwner: true })
    if (!input.reason?.trim()) throw new TaskValidationError('A cancellation reason is required.')

    const { taskRef, activationRef } = buildRefs(task, activation)
    return runOperation<DisplayTaskActivation>({
      operationId: input.operationId,
      kind: 'cancel',
      task: taskRef,
      activation: activationRef,
      payload: {
        taskId: task._id,
        activationId: activation.activationId,
        declarations: [...input.declarations].sort((a, b) => a.stepId.localeCompare(b.stepId))
      },
      execute: () => cancelActivation(actor, task, activation.activationId, input)
    })
  },

  /* Transfer an active activation to another responsible colleague. Only the current executor may. */
  async handover(actor: FirnUser, taskSlug: string, input: HandoverSchemaInput): Promise<DisplayTaskActivation> {
    const { task, activation } = await loadRecoveryContext(actor, taskSlug, input.activationId, { executorOnly: true })
    if (!input.acknowledged) {
      throw new TaskValidationError('Handover requires the current executor to acknowledge that progress is reconciled.')
    }
    if (activation.state !== 'active') {
      throw new TaskValidationError(`Only an active activation can be handed over (state is ${activation.state}).`)
    }

    const { taskRef, activationRef } = buildRefs(task, activation)
    return runOperation<DisplayTaskActivation>({
      operationId: input.operationId,
      kind: 'handover',
      task: taskRef,
      activation: activationRef,
      payload: { taskId: task._id, activationId: activation.activationId, toExecutorFirnId: input.toExecutorFirnId },
      execute: () => handover(task, activation.activationId, input)
    })
  },

  /* Resolve a needs_reconciliation activation step by step, releasing its retained holds. */
  async reconcile(actor: FirnUser, taskSlug: string, input: ReconcileSchemaInput): Promise<DisplayTaskActivation> {
    const { task, activation } = await loadRecoveryContext(actor, taskSlug, input.activationId, { executorOrOwner: true })

    const { taskRef, activationRef } = buildRefs(task, activation)
    return runOperation<DisplayTaskActivation>({
      operationId: input.operationId,
      kind: 'reconcile',
      task: taskRef,
      activation: activationRef,
      payload: {
        taskId: task._id,
        activationId: activation.activationId,
        resolutions: [...input.resolutions].sort((a, b) => a.stepId.localeCompare(b.stepId))
      },
      execute: () => reconcile(actor, task, activation.activationId, input)
    })
  }
}

interface RecoveryContext {
  task: TaskDocument
  activation: TaskActivationDocument
}

interface RecoveryAuth {
  executorOnly?: boolean
  executorOrOwner?: boolean
}

async function loadRecoveryContext(
  actor: FirnUser,
  taskSlug: string,
  activationId: string,
  auth: RecoveryAuth
): Promise<RecoveryContext> {
  const task = await TaskService.requireReadableTask(actor, taskSlug)
  const activation = await findActivation(task._id, activationId)
  if (!activation) throw new TaskNotFoundError()
  if (activation.task.id !== task._id) throw new TaskValidationError('Activation does not belong to this task.')

  if (auth.executorOnly) assertIsActivationExecutor(activation, actor, 'Only the current executor can perform this action.')
  if (auth.executorOrOwner) assertCanRecoverActivation(task, activation, actor)
  return { task, activation }
}

function buildRefs(task: TaskDocument, activation: TaskActivationDocument): {
  taskRef: TypedDocumentReference<TaskDocument>
  activationRef: TypedDocumentReference<TaskActivationDocument>
} {
  return {
    taskRef: { db: 'firn', id: task._id, type: 'task' },
    activationRef: { db: 'firn', id: activation._id, type: 'taskActivation' }
  }
}

/* The step states that still hold protections and can therefore be cancelled/reconciled. */
function isLiveStepState(state: TaskStepDocument['state']): boolean {
  return state === 'held' || state === 'executing' || state === 'needs_reconciliation'
}

/*
 * Steps this activation recorded as released but that are still held on its behalf: an earlier
 * cancellation was interrupted. A step another activation holds by now is not ours any more.
 */
async function unfinishedReleases(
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

async function cancelActivation(
  actor: FirnUser,
  task: TaskDocument,
  activationId: string,
  input: CancelActivationSchemaInput
): Promise<DisplayTaskActivation> {
  const activation = await findActivation(task._id, activationId)
  if (!activation) throw new TaskNotFoundError()

  const steps = await TaskService.getStepsForTask(task._id)
  const stepById = new Map(steps.map(s => [s.stepId, s]))
  const unfinished = await unfinishedReleases(activation, stepById)

  // A finished or already-cancelled activation has nothing left to abandon; refusing here keeps a
  // completed record from being rewritten as cancelled.
  if (activation.state !== 'active' && activation.state !== 'needs_reconciliation' && unfinished.length === 0) {
    throw new TaskValidationError(`An activation that is ${activation.state} cannot be cancelled.`)
  }

  const declByStep = new Map(input.declarations.map(d => [d.stepId, d.physicallyPerformed]))
  const liveSteps = activationMembers(activation)
    .map(entry => stepById.get(entry.stepId))
    .filter((s): s is TaskStepDocument => !!s && isLiveStepState(s.state))

  // Every still-held step must be declared, so cancellation can never silently drop a hold.
  for (const step of liveSteps) {
    if (!declByStep.has(step.stepId)) {
      throw new TaskValidationError(`Declare whether step ${step.stepId} was physically performed before cancelling.`)
    }
  }

  // A confirmation that failed after changing the inventory leaves its step held. The action receipt
  // outweighs a "not done" declaration: released, the step could be activated and applied again.
  const performed: TaskStepDocument[] = []
  const unperformed: TaskStepDocument[] = []
  for (const step of liveSteps) {
    const payload = executablePayload(activation, step)
    const done = declByStep.get(step.stepId) === true
      || (payload.kind === 'inventory' && await targetHasReceipt(payload.target.ref.id, activationId, step.stepId))
    if (done) performed.push(step)
    else unperformed.push(step)
  }

  // Record the release before touching any step: from the moment a step is `planned` again another
  // activation may take it, and this one must no longer count it as its own.
  await mutateActivation(activation, (doc) => {
    doc.cancellation = { reason: input.reason, by: toUserRef(actor), at: new Date().toISOString() }
    doc.releasedStepIds = [...new Set([...(doc.releasedStepIds ?? []), ...unperformed.map(step => step.stepId)])]
    return true
  })

  for (const step of performed) {
    // The physical world changed outside the confirm flow: keep the hold, flag for reconciliation.
    await writeStepOutcome(step, 'needs_reconciliation', {
      result: 'failed',
      performedBy: toUserRef(actor),
      performedAt: null,
      recordedAt: new Date().toISOString(),
      source: 'online',
      notes: input.reason,
      operationId: input.operationId,
      receiptLogRef: null,
      failureReason: 'Declared physically performed during cancellation; requires reconciliation.'
    })
  }

  // Nothing was done: release the step's holds and put it back on the checklist.
  for (const step of [...unfinished, ...unperformed]) {
    const payload = executablePayload(activation, step)
    if (payload.kind === 'inventory') {
      await releaseStepHolds(payload, activationId, step.stepId, activation.activationVersion, input.operationId)
    }
    const planned = activation.manifest.find(entry => entry.stepId === step.stepId)?.plannedPayload
    await writeStepReleased(step, planned ?? step.payload)
  }

  // Derive the activation state from the step documents just written: needs_reconciliation while any
  // step awaits it, otherwise cancelled (this is an explicit abandonment of the whole activation).
  const refreshed = await refreshActivationState(activation._id, { abandon: true })
  return toDisplayActivation(refreshed ?? activation, task.slug)
}

async function handover(
  task: TaskDocument,
  activationId: string,
  input: HandoverSchemaInput
): Promise<DisplayTaskActivation> {
  const activation = await findActivation(task._id, activationId)
  if (!activation) throw new TaskNotFoundError()

  const [newExecutor] = await resolveUsersByFirnIds([input.toExecutorFirnId])
  if (!newExecutor) throw new TaskValidationError('The new executor could not be resolved.')
  if (!canBeExecutor(task, newExecutor)) {
    throw new TaskValidationError('The new executor must be a responsible colleague on this task.')
  }

  const nextGeneration = activation.activationVersion + 1
  const newExecutorRef = toUserRef(newExecutor)

  // Re-stamp every live target hold with the new executor and generation so the handover is audited
  // on the resource itself; grid/capacity claims carry no executor and need no change.
  for (const claim of activation.reservationManifest) {
    if (claim.claimKind !== 'target' || claim.state === 'released' || !isActivationMember(activation, claim.stepId)) continue
    try {
      await acquireTargetHold(claim.resource.id, {
        activationId,
        stepId: claim.stepId,
        generation: nextGeneration,
        operationId: input.operationId,
        executor: newExecutorRef
      })
    }
    catch {
      // Best-effort re-stamp: enforcement uses the activation's executor, recovered explicitly if lost.
    }
  }

  await mutateActivation(activation, (doc) => {
    doc.executor = newExecutorRef
    doc.activationVersion = nextGeneration
    doc.reservationManifest = doc.reservationManifest.map(claim =>
      claim.claimKind === 'target' && claim.state !== 'released'
        ? { ...claim, generation: nextGeneration }
        : claim
    )
    // Earlier paper exports are now invalid: a handover advances the version they were printed for.
    doc.exports = []
    return true
  })

  const refreshed = await findActivation(task._id, activationId)
  return toDisplayActivation(refreshed ?? activation, task.slug)
}

async function reconcile(
  actor: FirnUser,
  task: TaskDocument,
  activationId: string,
  input: ReconcileSchemaInput
): Promise<DisplayTaskActivation> {
  const activation = await findActivation(task._id, activationId)
  if (!activation) throw new TaskNotFoundError()
  if (activation.state !== 'needs_reconciliation') {
    throw new TaskValidationError(`Only an activation needing reconciliation can be reconciled (state is ${activation.state}).`)
  }

  const steps = await TaskService.getStepsForTask(task._id)
  const stepById = new Map(steps.map(s => [s.stepId, s]))

  // Checked before anything is written: another activation's step must never be resolved from here.
  for (const { stepId } of input.resolutions) {
    if (!isActivationMember(activation, stepId)) {
      throw new TaskValidationError(`Step ${stepId} is not part of this activation.`)
    }
  }

  for (const resolution of input.resolutions) {
    const step = stepById.get(resolution.stepId)
    if (!step) throw new TaskValidationError(`Step ${resolution.stepId} does not belong to this task.`)
    if (step.state !== 'needs_reconciliation') continue

    const result: TaskStepResult = resolution.result === 'completed' ? 'completed' : 'skipped'
    const payload = executablePayload(activation, step)
    let receiptLogRef: TypedDocumentReference | null = null
    if (payload.kind === 'inventory') {
      // Inventory deleted in the meantime cancels the step instead of being reconciled.
      const missingId = await firstMissingResource(payload)
      if (missingId) {
        await invalidateStepsForDeletedResource(missingId, actor)
        continue
      }
      if (resolution.result === 'completed') {
        // The work was physically done outside the confirm flow, so the inventory record does not
        // show it yet. Apply the step's stored action now (once: guarded by the action receipt), so
        // the object's recorded location and status match where it really is. If the action cannot be
        // applied the step stays in needs_reconciliation with its holds, and the caller sees why.
        try {
          await applyStepActionOnce(actor, task, activation, step.stepId, payload, {
            operationId: `${input.operationId}:${step.stepId}`,
            source: 'online'
          })
        }
        catch (error) {
          await refreshActivationState(activation._id)
          const reason = error instanceof Error ? error.message : String(error)
          throw new TaskValidationError(
            `Step ${step.stepId} could not be recorded as completed: ${reason} Resolve this, or reconcile the step as skipped and correct the inventory by hand.`
          )
        }
        try {
          await consumeTargetHold(payload.target.ref.id, {
            activationId,
            stepId: step.stepId,
            generation: activation.activationVersion,
            operationId: input.operationId
          })
        }
        catch (error) {
          // A confirmation that failed late had already given up the hold, and another activation
          // may have taken the object since.
          if (!isReservationConflict(error)) throw error
        }
        receiptLogRef = { db: 'firn', id: payload.target.ref.id, type: payload.target.ref.type }
      }
      // Release the retained holds now that the true disposition is recorded.
      await releaseStepHolds(payload, activationId, step.stepId, activation.activationVersion, input.operationId)
    }

    await writeStepOutcome(step, resolution.result, {
      result,
      performedBy: toUserRef(actor),
      performedAt: null,
      recordedAt: new Date().toISOString(),
      source: 'online',
      notes: null,
      operationId: input.operationId,
      receiptLogRef,
      failureReason: null
    })
  }

  const refreshed = await refreshActivationState(activation._id)
  return toDisplayActivation(refreshed ?? activation, task.slug)
}

/* Apply a mutation to an activation document under CAS with a short retry. */
async function mutateActivation(
  activation: TaskActivationDocument,
  apply: (doc: TaskActivationDocument) => boolean
): Promise<void> {
  let current = activation
  for (let attempt = 0; attempt < 3; attempt++) {
    const draft: TaskActivationDocument = { ...current, updatedAt: new Date().toISOString() }
    if (!apply(draft)) return
    try {
      const result = await couchDB.updateDocument(current._id, draft, current._rev!)
      current._rev = result.rev
      return
    }
    catch (error) {
      if (!isCouchConflict(error)) throw error
      const fresh = await couchDB.getDocument<TaskActivationDocument>(current._id)
      if (!fresh) throw new TaskConflictError('The activation was removed during recovery.')
      current = fresh
    }
  }
  throw new TaskConflictError('The activation was modified concurrently during recovery.')
}
