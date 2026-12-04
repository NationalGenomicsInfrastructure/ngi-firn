import type { TaskReconcileResult } from '~~/schemas/tasks/enums'
import type { DisplayTaskActivation, DisplayTaskStep } from '~~/types/productivity'

/*
 * The ticks of a recording before it is sent. Only what the user marked is stored; what follows from
 * it (a step whose prerequisite is skipped is skipped too) is derived, so taking back a mark takes
 * back its consequences. The server enforces the prerequisite rule (activations.record); this only
 * keeps a user from composing a request it would refuse.
 */

export type StepMarks = Partial<Record<string, TaskReconcileResult>>

type RecordedActivation = Pick<DisplayTaskActivation, 'steps' | 'releasedStepIds'>

export interface StepMarkState {
  mark: TaskReconcileResult | null
  /* Why the step cannot be marked done; null when it can. */
  doneBlockedBy: { stepId: string, reason: 'skipped' | 'unmarked' } | null
  /* True when the step is skipped because a prerequisite is marked skipped. */
  forced: boolean
}

/* The effective state of every held step of the activation. */
export function markStates(activation: RecordedActivation, marks: StepMarks): Map<string, StepMarkState> {
  const byId = new Map(activation.steps.map(step => [step.stepId, step]))
  const released = new Set(activation.releasedStepIds)
  const states = new Map<string, StepMarkState>()

  const resolve = (step: DisplayTaskStep): StepMarkState => {
    const known = states.get(step.stepId)
    if (known) return known
    let doneBlockedBy: StepMarkState['doneBlockedBy'] = null
    let forced = false
    for (const stepId of step.dependsOn) {
      const prerequisite = byId.get(stepId)
      // Prerequisites outside the activation were completed before it started.
      if (!prerequisite && !released.has(stepId)) continue
      if (prerequisite?.state === 'completed') continue
      const mark = prerequisite?.state === 'held' ? resolve(prerequisite).mark : null
      if (mark === 'completed') continue
      if (mark === 'skipped') forced = true
      // A released prerequisite is not in the activation any more, so nothing here can do it.
      const unperformable = !prerequisite || mark === 'skipped' || prerequisite.state === 'skipped' || prerequisite.state === 'cancelled'
      if (!doneBlockedBy || unperformable) doneBlockedBy = { stepId, reason: unperformable ? 'skipped' : 'unmarked' }
    }
    const own = marks[step.stepId] ?? null
    const state: StepMarkState = {
      mark: forced ? 'skipped' : own === 'completed' && doneBlockedBy ? null : own,
      doneBlockedBy,
      forced
    }
    states.set(step.stepId, state)
    return state
  }

  for (const step of activation.steps) if (step.state === 'held') resolve(step)
  return states
}

/* Mark every unmarked held step done where possible. Follow-ups wait until someone says so. */
export function markRestDone(activation: RecordedActivation, marks: StepMarks): StepMarks {
  const next = { ...marks }
  let grew = true
  while (grew) {
    grew = false
    const states = markStates(activation, next)
    for (const step of activation.steps) {
      const state = states.get(step.stepId)
      if (!state || step.followUpOf || state.mark || state.doneBlockedBy) continue
      next[step.stepId] = 'completed'
      grew = true
    }
  }
  return next
}

/* The outcomes to send: every held step with an effective mark, in checklist order. */
export function markedOutcomes(activation: RecordedActivation, marks: StepMarks) {
  const states = markStates(activation, marks)
  return activation.steps.flatMap((step) => {
    const result = states.get(step.stepId)?.mark
    return result ? [{ stepId: step.stepId, result }] : []
  })
}
