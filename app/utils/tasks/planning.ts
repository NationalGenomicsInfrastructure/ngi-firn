import { type RelocatingAction, isAlterAction } from '~~/schemas/inventory/metadata'
import type { TaskDestinationInput, TaskTargetKind } from '~~/schemas/tasks/common'
import { type TaskInventoryAction, isOpenStepState, taskInventoryActionSchema } from '~~/schemas/tasks/enums'
import type { InventoryStepPayloadInput, StepDefinitionSchemaInput } from '~~/schemas/tasks/steps'
import type { DisplayTaskStep } from '~~/types/productivity'
import type { GridCoordinate } from '~/utils/inventory/grid'

/*
 * Between the inventory UI and the steps of the planned task. What the dialogs submit is converted
 * to step definitions here and nowhere else, one step per selected object. A planned step never sets `expectedStatus`; the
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

/* `stampArrivalDate` only applies to placing items; the server refuses it otherwise. */
export function relocationSteps(
  action: RelocatingAction,
  kind: TaskTargetKind,
  slugs: string[],
  destination: TaskDestinationInput,
  options: { stampArrivalDate?: boolean } = {}
): StepDefinitionSchemaInput[] {
  return slugs.map(slug => ({
    payload: action === 'place'
      ? { kind: 'inventory', action, target: { kind, slug }, destination, stampArrivalDate: options.stampArrivalDate }
      : { kind: 'inventory', action, target: { kind, slug }, destination }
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

/* A grid cell an open step of the planned task puts something into, with that step's list number. */
export interface PlannedCell extends GridCoordinate {
  step: number
}

/* The cells of one container the task already targets; `steps` is the whole checklist in order. */
export function plannedCells(steps: DisplayTaskStep[], containerSlug: string): PlannedCell[] {
  return steps.flatMap(({ payload, state }, index) => {
    if (payload.kind !== 'inventory' || !isOpenStepState(state)) return []
    const { parent, position } = payload.destination ?? {}
    if (!position || parent?.entity.kind !== 'container' || parent.entity.slug !== containerSlug) return []
    return [{ level: position.level ?? 1, row: position.row, column: position.column, step: index + 1 }]
  })
}
