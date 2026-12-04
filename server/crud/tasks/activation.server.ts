/*
 * TaskActivationService - explicit activation of a selected subset of a task's planned steps.
 *
 * Activation freezes an executable manifest and acquires the physical holds that protect the
 * selected work (target holds, destination grid-cell / capacity claims). Only after every selected
 * step is protected does the activation become `active` and exportable. Planning never reaches here:
 * drafts, unassigned tasks and generated reminders acquire no holds.
 *
 * Concurrency is kept deliberately simple (see repository guidance: ~40 users, rarely overlapping).
 * The hold primitives are individually idempotent and the whole workflow is wrapped in a
 * TaskOperationDocument, so a retried activation replays its stored result instead of re-acquiring.
 */
import { couchDB, generateCouchDocId, isCouchConflict } from '../../database/couchdb'
import type { FirnUser } from '../../../types/auth'
import type { TypedDocumentReference } from '../../../types/references'
import type {
  DisplayMyTaskActivation,
  DisplayTaskActivation,
  DisplayTaskActivationPreview,
  TaskActivationDocument,
  TaskActivationIssueKind,
  TaskDocument,
  TaskActivationManifestEntry,
  TaskReservationClaim,
  TaskStepDocument
} from '../../../types/productivity'
import type { ActivateStepsSchemaInput, PreviewActivationSchemaInput } from '../../../schemas/tasks/execution'
import { activationActionsFor, activationRefusal, assertCanExecuteTask, canReadTask, isLiveActivation } from '../../auth/taskPolicy'
import {
  acquireCapacityClaim,
  acquireGridCellClaim,
  acquireTargetHold,
  isReservationConflict,
  releaseParentClaimsForStep,
  releaseTargetHold,
  type CapacityChildKind
} from '../inventory/reservations.server'
import { invalidateStepsForDeletedResource } from './invalidation.server'
import { resolveUserRefs, toUserRef } from '../users.server'
import { TaskService } from './tasks.server'
import { TaskStepService } from './steps.server'
import {
  type ActivationEvaluation,
  type ActivationIssue,
  type PlannedClaim,
  evaluateActivation,
  orderClaims,
  stepsExcludedWith
} from './activationPlan.server'
import { TaskConflictError, TaskNotFoundError, TaskValidationError } from './common'
import { activationMembers, loadActivationsForTask, unfinishedReleases } from './stepState.server'
import { runOperation } from './operations.server'

/* Fetch a specific activation of a task by its public activationId, or null when absent. */
export async function findActivation(
  taskId: string,
  activationId: string
): Promise<TaskActivationDocument | null> {
  const rows = (await couchDB.queryView<[string, string], null, TaskActivationDocument>(
    'firn-tasks',
    'activations_by_task',
    { startkey: [taskId, ''], endkey: [taskId, '\ufff0'], include_docs: true }
  )).rows
  const doc = rows
    .map(r => r.doc)
    .find((d): d is TaskActivationDocument => !!d && d.type === 'taskActivation' && d.activationId === activationId)
  return doc ?? null
}

export const TaskActivationService = {
  /*
   * Activate `stepIds` (plus their unresolved prerequisite closure) of an open, assigned task,
   * binding the acting user as sole executor and acquiring the holds that protect the work.
   */
  async activateSteps(
    actor: FirnUser,
    taskSlug: string,
    input: ActivateStepsSchemaInput
  ): Promise<DisplayTaskActivation> {
    const task = await requireActivatableTask(actor, taskSlug)

    const taskRef: TypedDocumentReference<TaskDocument> = { db: 'firn', id: task._id, type: 'task' }
    return runOperation<DisplayTaskActivation>({
      operationId: input.operationId,
      kind: 'activation',
      task: taskRef,
      activation: null,
      payload: {
        taskId: task._id,
        stepIds: [...input.stepIds].sort(),
        overrides: [...input.overrides ?? []].sort((a, b) => a.stepId.localeCompare(b.stepId)),
        editVersion: task.editVersion
      },
      execute: () => activate(task, actor, input, taskRef)
    })
  },

  /* The actor's own unfinished work across all tasks, the most pressing task first. */
  async listMine(actor: FirnUser): Promise<DisplayMyTaskActivation[]> {
    const rows = (await couchDB.queryView<string, null, TaskActivationDocument>('firn-tasks', 'activations_by_executor', {
      key: actor._id,
      include_docs: true
    })).rows
    const activations = rows
      .map(r => r.doc)
      .filter((d): d is TaskActivationDocument => !!d && d.type === 'taskActivation' && isLiveActivation(d))
    const docs = await couchDB.getDocumentsByIds<TaskDocument>([...new Set(activations.map(a => a.task.id))])
    const taskById = new Map(docs.flatMap(doc => doc && canReadTask(doc, actor) ? [[doc._id, doc] as const] : []))
    const mine = activations.flatMap((activation) => {
      const task = taskById.get(activation.task.id)
      return task ? [{ activation, task }] : []
    })
    // Tasks without a due date come last.
    const due = (task: TaskDocument) => task.dueDate ?? '\uffff'
    mine.sort((a, b) => due(a.task).localeCompare(due(b.task)) || a.activation.createdAt.localeCompare(b.activation.createdAt))
    return Promise.all(mine.map(async ({ activation, task }) => ({
      ...await toDisplayActivation(activation, task, actor),
      task: { title: task.title, importance: task.importance, dueDate: task.dueDate }
    })))
  },

  /* What activating this selection would do and what stands in its way. Writes nothing. */
  async previewActivation(
    actor: FirnUser,
    taskSlug: string,
    input: PreviewActivationSchemaInput
  ): Promise<DisplayTaskActivationPreview> {
    const task = await requireActivatableTask(actor, taskSlug)
    const steps = await TaskService.getStepsForTask(task._id)
    return toDisplayPreview(await evaluateActivation(steps, input.stepIds, input.overrides))
  },

  /* Every activation of a readable task, oldest first. */
  async listActivations(actor: FirnUser, taskSlug: string): Promise<DisplayTaskActivation[]> {
    const task = await TaskService.requireReadableTask(actor, taskSlug)
    const activations = (await loadActivationsForTask(task._id))
      .sort((a, b) => a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)
    return Promise.all(activations.map(activation => toDisplayActivation(activation, task, actor)))
  },

  /* One activation of a readable task, addressed by its public activationId. */
  async getActivation(actor: FirnUser, taskSlug: string, activationId: string): Promise<DisplayTaskActivation> {
    const task = await TaskService.requireReadableTask(actor, taskSlug)
    const activation = await findActivation(task._id, activationId)
    if (!activation) throw new TaskNotFoundError('Activation not found.')
    return toDisplayActivation(activation, task, actor)
  }
}

/* Core activation protocol. Runs inside an idempotent operation wrapper. */
async function activate(
  task: TaskDocument,
  actor: FirnUser,
  { stepIds: requestedStepIds, overrides, operationId }: ActivateStepsSchemaInput,
  taskRef: TypedDocumentReference<TaskDocument>
): Promise<DisplayTaskActivation> {
  const steps = await TaskService.getStepsForTask(task._id)

  const evaluation = await evaluateActivation(steps, requestedStepIds, overrides)
  const toActivate = evaluation.steps.map(entry => entry.step)

  // A selection that is itself wrong is refused before anything else is looked at.
  throwOn(evaluation.issues.find(issue => issue.kind === 'step_not_planned' || issue.kind === 'prerequisite_blocked'))

  // Safety net: a step whose target or destination was deleted is cancelled rather than activated.
  if (evaluation.missingResourceIds.length > 0) {
    for (const resourceId of evaluation.missingResourceIds) await invalidateStepsForDeletedResource(resourceId, actor)
    throw new TaskValidationError(
      'Some of the selected steps referred to inventory that no longer exists and were cancelled. Review the task and activate the remaining steps again.'
    )
  }
  throwOn(evaluation.issues[0])
  const plannedClaims = evaluation.claims

  const activationId = generateCouchDocId('actv')
  const generation = 1

  // Acquire holds in deterministic resource order; roll back this attempt's claims on any conflict.
  const acquired: PlannedClaim[] = []
  try {
    for (const claim of orderClaims(plannedClaims)) {
      await acquireOne(claim, activationId, operationId, generation, toUserRef(actor))
      acquired.push(claim)
    }
  }
  catch (error) {
    await releaseClaims(acquired, activationId, operationId)
    if (isReservationConflict(error)) {
      throw new TaskValidationError(reservationFailureMessage(error))
    }
    throw error
  }

  // Freeze the executable definition, with any override and with the grid cell picked for a
  // destination that was planned without one, so execution places into exactly the reserved cell.
  const snapshots = new Map(evaluation.steps.map(entry => [entry.step.stepId, entry.payload]))
  const manifest: TaskActivationManifestEntry[] = toActivate.map(step => ({
    stepId: step.stepId,
    definitionVersion: step.definitionVersion,
    snapshot: snapshots.get(step.stepId)!,
    plannedPayload: step.payload
  }))
  const reservationManifest: TaskReservationClaim[] = plannedClaims.map(claim => ({
    stepId: claim.stepId,
    resource: claim.resource,
    claimKind: claim.claimKind,
    position: claim.position,
    generation,
    state: 'held'
  }))

  const now = new Date().toISOString()
  const executor = toUserRef(actor)
  const draft: Omit<TaskActivationDocument, '_rev'> = {
    _id: generateCouchDocId('task-activation'),
    type: 'taskActivation',
    schema: 1,
    activationId,
    task: taskRef,
    executor,
    state: 'active',
    activationVersion: generation,
    manifest,
    reservationManifest,
    exports: [],
    createdAt: now,
    updatedAt: now,
    finishedAt: null
  }

  let activationDoc: TaskActivationDocument | null = null
  const heldSteps: TaskStepDocument[] = []
  try {
    const created = await couchDB.createDocument(draft)
    const readBack = await couchDB.getDocument<TaskActivationDocument>(created.id)
    if (!readBack) throw new Error('Failed to read back the created activation.')
    activationDoc = readBack

    for (const step of toActivate) {
      // The step shows the reserved cell too, so the executor knows where the object goes.
      heldSteps.push(await setStepState(step, 'held', snapshots.get(step.stepId)))
    }
  }
  catch (error) {
    // Preparation failed after holds were acquired: return the steps already marked held to planned
    // (so they can be activated again), release this attempt's protections and mark the half-built
    // activation cancelled so it is never presented as executable.
    for (const step of heldSteps) {
      try {
        const original = toActivate.find(candidate => candidate.stepId === step.stepId)
        await setStepState(step, 'planned', original?.payload)
      }
      catch {
        // Best-effort: a step that cannot be reverted now is surfaced by the failed operation record.
      }
    }
    await releaseClaims(plannedClaims, activationId, operationId)
    if (activationDoc) {
      await cancelActivationDoc(activationDoc)
    }
    throw error
  }

  return toDisplayActivation(activationDoc, task, actor, heldSteps)
}

/*
 * Project an activation document into its client-safe display form, with what `actor` may do with
 * it. `heldSteps` optionally supplies the already-loaded step documents (as during activation);
 * otherwise the manifest's steps are re-read from the task. A replayed operation returns the actions
 * as they were when it ran; clients refetch after every workflow call.
 */
export async function toDisplayActivation(
  activation: TaskActivationDocument,
  task: TaskDocument,
  actor: FirnUser,
  heldSteps?: TaskStepDocument[]
): Promise<DisplayTaskActivation> {
  const [executorRef] = await resolveUserRefs([activation.executor])
  if (!executorRef) throw new Error('Failed to resolve the activation executor.')
  const allSteps = heldSteps ?? await TaskService.getStepsForTask(activation.task.id)
  const memberIds = new Set(activationMembers(activation).map(entry => entry.stepId))
  const steps = allSteps.filter(step => memberIds.has(step.stepId))
  const displaySteps = await Promise.all(steps.map(step => TaskStepService.toDisplayStep(step)))
  const unfinished = await unfinishedReleases(activation, new Map(allSteps.map(step => [step.stepId, step])))
  return {
    activationId: activation.activationId,
    taskSlug: task.slug,
    executor: executorRef,
    state: activation.state,
    activationVersion: activation.activationVersion,
    steps: displaySteps,
    releasedStepIds: activation.releasedStepIds ?? [],
    actions: activationActionsFor(task, actor, activation, unfinished.length > 0),
    createdAt: activation.createdAt,
    updatedAt: activation.updatedAt,
    finishedAt: activation.finishedAt
  }
}

async function acquireOne(
  claim: PlannedClaim,
  activationId: string,
  operationId: string,
  generation: number,
  executor: TypedDocumentReference<FirnUser>
): Promise<void> {
  if (claim.claimKind === 'target') {
    await acquireTargetHold(claim.resource.id, {
      activationId,
      stepId: claim.stepId,
      generation,
      operationId,
      executor
    })
    return
  }
  if (claim.claimKind === 'gridCell') {
    await acquireGridCellClaim(claim.resource.id, claim.position!, {
      activationId,
      stepId: claim.stepId,
      generation,
      operationId
    })
    return
  }
  if (claim.claimKind === 'capacity') {
    await acquireCapacityClaim(
      claim.resource.id,
      claim.category as string,
      claim.childKind as CapacityChildKind,
      1,
      { activationId, stepId: claim.stepId, generation, operationId }
    )
  }
}

/* Idempotently release every claim recorded for this activation attempt. */
async function releaseClaims(
  claims: PlannedClaim[],
  activationId: string,
  operationId: string
): Promise<void> {
  for (const claim of claims) {
    try {
      if (claim.claimKind === 'target') {
        await releaseTargetHold(claim.resource.id, {
          activationId,
          stepId: claim.stepId,
          generation: 1,
          operationId
        })
      }
      else {
        await releaseParentClaimsForStep(claim.resource.id, { activationId, stepId: claim.stepId })
      }
    }
    catch {
      // Best-effort rollback: a resource that cannot be released now is reported via the failed
      // operation record and recovered explicitly, never silently left in an inconsistent claim.
    }
  }
}

/*
 * Persist a new step lifecycle state (and, when given, the payload that goes with it), retrying once
 * on a concurrent edit.
 */
async function setStepState(
  step: TaskStepDocument,
  state: TaskStepDocument['state'],
  payload?: TaskStepDocument['payload']
): Promise<TaskStepDocument> {
  let current = step
  for (let attempt = 0; attempt < 2; attempt++) {
    const updated: TaskStepDocument = {
      ...current,
      state,
      ...(payload ? { payload } : {}),
      updatedAt: new Date().toISOString()
    }
    try {
      const result = await couchDB.updateDocument(current._id, updated, current._rev!)
      return { ...updated, _id: result.id, _rev: result.rev }
    }
    catch (error) {
      if (!isCouchConflict(error)) throw error
      const fresh = await couchDB.getDocument<TaskStepDocument>(current._id)
      if (!fresh) throw new TaskConflictError('The step was removed during activation.')
      current = fresh
    }
  }
  throw new TaskConflictError('The step was modified concurrently during activation.')
}

async function cancelActivationDoc(activation: TaskActivationDocument): Promise<void> {
  try {
    const updated: TaskActivationDocument = {
      ...activation,
      state: 'cancelled',
      updatedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString()
    }
    await couchDB.updateDocument(activation._id, updated, activation._rev!)
  }
  catch {
    // The activation is already protected by a failed operation record; leave recovery explicit.
  }
}

const RESERVATION_ISSUES: TaskActivationIssueKind[] = ['target_reserved', 'cell_unavailable', 'no_capacity']

function throwOn(issue: ActivationIssue | undefined): void {
  if (!issue) return
  throw new TaskValidationError(RESERVATION_ISSUES.includes(issue.kind) ? `Cannot activate: ${issue.message}` : issue.message)
}

/* Project an evaluation into the preview a client sees. */
async function toDisplayPreview(evaluation: ActivationEvaluation): Promise<DisplayTaskActivationPreview> {
  const selection = evaluation.steps.map(entry => entry.step)
  const holders = evaluation.issues.flatMap(issue => issue.holder ?? [])
  const resolved = await resolveUserRefs(holders as TypedDocumentReference<FirnUser>[])
  const holderById = new Map(holders.map((holder, index) => [holder.id, resolved[index] ?? null]))
  const included = new Set(selection.map(step => step.stepId))
  const steps = await Promise.all(evaluation.steps.map(async ({ step, payload, inclusion, cellPicked }) => {
    const display = (await TaskStepService.toDisplayStep({ ...step, payload })).payload
    return {
      stepId: step.stepId,
      inclusion,
      excludeWith: stepsExcludedWith(step.stepId, selection),
      destination: display.kind === 'inventory' ? display.destination : null,
      cellPicked,
      issues: evaluation.issues.filter(issue => issue.stepId === step.stepId).map(issue => ({
        kind: issue.kind,
        message: issue.message,
        // A follow-up comes back with the step it follows, so leaving it out alone does nothing.
        resolutions: step.followUpOf && included.has(step.followUpOf)
          ? issue.resolutions.filter(r => r !== 'excludeStep')
          : issue.resolutions,
        heldBy: issue.holder ? holderById.get(issue.holder.id) ?? null : null,
        suggestedCell: issue.suggestedCell
      }))
    }
  }))
  return { steps, activatable: evaluation.issues.length === 0 }
}

/* Only an open, unarchived task can be activated, by someone who may carry it out. */
async function requireActivatableTask(actor: FirnUser, taskSlug: string): Promise<TaskDocument> {
  const task = await TaskService.requireReadableTask(actor, taskSlug)
  assertCanExecuteTask(task, actor)
  const refusal = activationRefusal(task)
  if (refusal) throw new TaskValidationError(refusal)
  return task
}

function reservationFailureMessage(error: unknown): string {
  const base = error instanceof Error && error.message ? error.message : 'A target or destination is reserved.'
  return `Cannot activate: ${base}`
}
