import type { GridPosition } from '~~/types/inventory'
import { gridLabel } from '~/utils/inventory/grid'
import type { StepPayloadInput } from '~~/schemas/tasks/steps'
import type { TaskContextKind, TaskDestinationKind, TaskTargetKind } from '~~/schemas/tasks/common'
import type { DisplayTaskStep, DisplayTaskStepPayload } from '~~/types/productivity'
import { getActionTypeMeta } from '~/utils/inventory/actionLog'

/* A step in one line, e.g. "Move Tube 12" or the title of a to-do. */
export function stepSummary({ payload }: Pick<DisplayTaskStep, 'payload'>): string {
  return payload.kind === 'text'
    ? payload.title
    : `${getActionTypeMeta(payload.action).progressive} ${payload.target.entity.name}`
}

/* Checklist numbers by stepId; the stored `order` may have gaps after removals. */
export function stepNumbers(steps: Pick<DisplayTaskStep, 'stepId'>[]): Map<string, number> {
  return new Map(steps.map((step, index) => [step.stepId, index + 1]))
}

/* Server messages name steps by id; users know them by their checklist number. */
export function withStepNumbers(message: string, numbers: Map<string, number>): string {
  let result = message
  for (const [stepId, number] of numbers) {
    result = result.replaceAll(`Step ${stepId}`, `Step #${number}`).replaceAll(stepId, `#${number}`)
  }
  return result
}

export function slotLabel(position: GridPosition): string {
  return position.label || gridLabel(position.row, position.column, position.level)
}

/* The texts of a step a user can edit: a to-do's title and body, an inventory step's note. */
export interface StepTexts {
  title: string
  note: string
}

export function stepTexts(payload: DisplayTaskStepPayload): StepTexts {
  return payload.kind === 'text'
    ? { title: payload.title, note: payload.body ?? '' }
    : { title: '', note: payload.notes ?? '' }
}

/*
 * The wire form of a stored step with new texts. An update replaces the whole payload, so every
 * other field is carried over from the step as it is.
 */
export function toStepPayloadInput(payload: DisplayTaskStepPayload, texts: StepTexts): StepPayloadInput {
  const note = texts.note.trim() || null
  if (payload.kind === 'text') {
    return {
      kind: 'text',
      title: texts.title.trim(),
      body: note,
      contextRefs: payload.contextRefs?.map(ref => ({ kind: ref.kind as TaskContextKind, slug: ref.slug })) ?? null
    }
  }

  const { action, targetKind, target, destination, expectedStatus } = payload
  // The server projects a payload from a stored one, so action, target and destination match; the
  // flat display type just cannot express which combinations exist.
  return {
    kind: 'inventory',
    action,
    target: { kind: targetKind as TaskTargetKind, slug: target.entity.slug },
    ...(destination && {
      destination: {
        kind: destination.parent.entity.kind as TaskDestinationKind,
        slug: destination.parent.entity.slug,
        position: destination.position
      }
    }),
    expectedStatus,
    notes: note
  } as StepPayloadInput
}
