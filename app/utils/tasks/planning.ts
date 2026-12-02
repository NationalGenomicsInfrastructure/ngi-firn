import { type RelocatingAction, isAlterAction } from '~~/schemas/inventory/metadata'
import type { TaskDestinationInput, TaskTargetKind } from '~~/schemas/tasks/common'
import { type TaskInventoryAction, taskInventoryActionSchema } from '~~/schemas/tasks/enums'
import type { InventoryStepPayloadInput, StepDefinitionSchemaInput } from '~~/schemas/tasks/steps'

/*
 * What the inventory dialogs submit while a task is planned: the one conversion from their input to
 * step definitions, one step per selected object. A planned step never sets `expectedStatus`; the
 * status is simulated and checked when the task is activated.
 */

/* The lifecycle actions a step can perform that need no destination. */
export type PlannableAlterAction = Exclude<TaskInventoryAction, RelocatingAction>

/*
 * The actions an "Act" dialog can plan for objects of one kind. They are not filtered by the current
 * status, because earlier steps may change it before this one is carried out.
 */
export function plannableAlterActions(kind: TaskTargetKind): PlannableAlterAction[] {
  return taskInventoryActionSchema.options.filter((action): action is PlannableAlterAction =>
    isAlterAction(action) && (action !== 'dispose' || kind === 'item'))
}

export function relocationSteps(
  action: RelocatingAction,
  kind: TaskTargetKind,
  slugs: string[],
  destination: TaskDestinationInput
): StepDefinitionSchemaInput[] {
  return slugs.map(slug => ({
    payload: { kind: 'inventory', action, target: { kind, slug }, destination }
  }))
}

export function alterationSteps(
  action: PlannableAlterAction,
  kind: TaskTargetKind,
  slugs: string[],
  note: string
): StepDefinitionSchemaInput[] {
  return slugs.map(slug => ({
    // plannableAlterActions offers `dispose` for items only; the schema cannot be told that here.
    payload: { kind: 'inventory', action, target: { kind, slug }, notes: note.trim() || null } as InventoryStepPayloadInput
  }))
}
