import { z } from 'zod'
import { inventoryActionSchema } from '../inventory/metadata'

/*
 * Task enums that reach the client, as procedure input or as output the UI renders or filters on.
 * They are defined once here; types/productivity.ts derives its types from them via z.infer and
 * re-exports them. Backend-internal enums (operation, reservation and reminder states) stay static.
 */

/* Who may read a task. `public` means every approved application user, not anonymous internet. */
export const taskVisibilitySchema = z.enum(['private', 'public'])

/*
 * Aggregate task lifecycle. `open` covers preliminary, partly activated and partly resolved work;
 * per-step and per-activation state is tracked on the respective documents, never inferred from
 * this field. An open task becomes `completed` by itself once no step is open, none is live and at
 * least one was completed (completeTaskIfDone). Closed tasks stay until their owner deletes them.
 */
export const taskStatusSchema = z.enum(['draft', 'open', 'completed', 'cancelled'])

/* Task-level importance axis of the two-dimensional priority model. */
export const taskImportanceSchema = z.enum(['important', 'ordinary'])

/* Computed urgency axis: a due date within the working-day horizon (or overdue), or an aged important task. */
export const taskUrgencySchema = z.enum(['urgent', 'not_urgent'])

/* The four priority quadrants derived from importance × urgency. */
export const taskQuadrantSchema = z.enum([
  'important_urgent',
  'important_not_urgent',
  'ordinary_urgent',
  'ordinary_not_urgent'
])

/*
 * Per-step lifecycle. A step is `planned` until an activation acquires its holds (`held`), is
 * `executing` while a confirmation operation runs, then reaches a terminal `completed`/`skipped`/
 * `cancelled`. A failed or ambiguous operation enters `needs_reconciliation` and keeps its
 * protective holds until a human resolves it.
 */
export const taskStepStateSchema = z.enum([
  'planned',
  'held',
  'executing',
  'completed',
  'skipped',
  'cancelled',
  'needs_reconciliation'
])

export function isTerminalStepState(state: z.infer<typeof taskStepStateSchema>): boolean {
  return state === 'completed' || state === 'skipped' || state === 'cancelled'
}

/* A step that has not reached a terminal state: it may still be activated, executed or reconciled. */
export function isOpenStepState(state: z.infer<typeof taskStepStateSchema>): boolean {
  return !isTerminalStepState(state)
}

/* A step that still holds protections: it can be cancelled or reconciled. */
export function isLiveStepState(state: z.infer<typeof taskStepStateSchema>): boolean {
  return state === 'held' || state === 'executing' || state === 'needs_reconciliation'
}

/* Terminal result recorded for a resolved step. */
export const taskStepResultSchema = z.enum(['completed', 'skipped', 'cancelled', 'failed'])

/* The true outcome an executor declares when reconciling a step: done, or not done. */
export const taskReconcileResultSchema = taskStepResultSchema.extract(['completed', 'skipped'])

/* How the executor reported a step outcome. */
export const taskExecutionSourceSchema = z.enum(['scanner', 'paper', 'online'])

/* Lifecycle of an activation (a frozen, held unit of selected executable work). */
export const taskActivationStateSchema = z.enum([
  'preparing',
  'active',
  'finished',
  'cancelling',
  'cancelled',
  'needs_reconciliation'
])

/* Role of the requesting user relative to a task, used to drive client affordances. */
export const taskViewerRoleSchema = z.enum(['owner', 'responsible', 'viewer', 'public'])

/* What became of one outcome of a recording. */
export const taskRecordStepStatusSchema = z.enum([
  'completed',
  'skipped',
  'already_resolved',
  'blocked',
  'failed'
])

/* Why a step cannot be activated as selected. */
export const taskActivationIssueKindSchema = z.enum([
  'step_not_planned',
  'prerequisite_blocked',
  'object_deleted',
  'status_not_allowed',
  'destination_unfit',
  'target_reserved',
  'cell_unavailable',
  'no_capacity'
])

/*
 * The ways out of an activation issue, decided by the server: override the destination with no cell
 * (`autoCell`), another cell (`chooseCell`) or another parent (`chooseDestination`), or leave the
 * step out of the selection (`excludeStep`).
 */
export const taskActivationResolutionSchema = z.enum(['autoCell', 'chooseCell', 'chooseDestination', 'excludeStep'])

/* Why a step is part of an activation. */
export const taskActivationInclusionSchema = z.enum(['selected', 'prerequisite', 'follow_up'])

/*
 * What a user can do with a task as a whole, named after the procedures. The server tells each user
 * which of these it offers them (DisplayTask.actions).
 *
 * `edit` covers the task's own details (title, description, importance, due date) and its project
 * links: both are owner-only bookkeeping that never touches the inventory, so they share one rule.
 */
export const taskActionSchema = z.enum(['edit', 'setSharing', 'planSteps', 'finalize', 'activate', 'claim', 'releaseResponsibility', 'cancel', 'delete'])

/* What a user can do with an activation, as offered in DisplayTaskActivation.actions. */
export const taskActivationActionSchema = z.enum(['record', 'handover', 'cancel', 'reconcile'])

/* What a user can do with one step; the server tells each user which (DisplayTaskStep.actions). */
export const taskStepActionSchema = z.enum(['edit', 'remove'])

/* The inventory actions a task step can plan (dispose is item-only, enforced by the step schema). */
export const taskInventoryActionSchema = inventoryActionSchema.extract(['checkout', 'return', 'move', 'locate', 'place', 'consign', 'dispose'])

export type TaskActivationIssueKind = z.infer<typeof taskActivationIssueKindSchema>
export type TaskActivationResolution = z.infer<typeof taskActivationResolutionSchema>
export type TaskActivationInclusion = z.infer<typeof taskActivationInclusionSchema>
export type TaskVisibility = z.infer<typeof taskVisibilitySchema>
export type TaskStatus = z.infer<typeof taskStatusSchema>
export type TaskImportance = z.infer<typeof taskImportanceSchema>
export type TaskUrgency = z.infer<typeof taskUrgencySchema>
export type TaskQuadrant = z.infer<typeof taskQuadrantSchema>
export type TaskStepState = z.infer<typeof taskStepStateSchema>
export type TaskStepResult = z.infer<typeof taskStepResultSchema>
export type TaskReconcileResult = z.infer<typeof taskReconcileResultSchema>
export type TaskExecutionSource = z.infer<typeof taskExecutionSourceSchema>
export type TaskActivationState = z.infer<typeof taskActivationStateSchema>
export type DisplayTaskViewerRole = z.infer<typeof taskViewerRoleSchema>
export type TaskRecordStepStatus = z.infer<typeof taskRecordStepStatusSchema>
export type TaskInventoryAction = z.infer<typeof taskInventoryActionSchema>
export type TaskAction = z.infer<typeof taskActionSchema>
export type TaskActivationAction = z.infer<typeof taskActivationActionSchema>
export type TaskStepAction = z.infer<typeof taskStepActionSchema>
