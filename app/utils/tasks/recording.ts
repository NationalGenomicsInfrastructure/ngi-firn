import type { TaskReconcileResult } from '~~/schemas/tasks/enums'
import type { DisplayTaskActivation, DisplayTaskStep } from '~~/types/productivity'

/*
 * The ticks of a recording before it is sent. Only what the user marked is stored; what follows from
 * it (a step whose prerequisite is skipped is skipped too) is derived, so taking back a mark takes
 * back its consequences. The server enforces the prerequisite rule (activations.record); this only
 * keeps a user from composing a request it would refuse.
 */

export type StepMarks = Partial<Record<string, TaskReconcileResult>>

/* A recording that was sent but not answered. */
export interface RecordingAttempt {
  /* The outcomes sent, serialised. */
  request: string
  operationId: string
  reportedAt: string
}

/* What is kept of a recording in progress. */
export interface RecordingDraft {
  marks: StepMarks
  attempt: RecordingAttempt | null
}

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

/* A stored draft as it applies now: ticks of steps that are no longer held are dropped. */
export function reconcileDraft(draft: RecordingDraft | undefined, activation: Pick<DisplayTaskActivation, 'steps'>): RecordingDraft {
  const held = new Set(activation.steps.flatMap(step => step.state === 'held' ? step.stepId : []))
  const marks = Object.fromEntries(Object.entries(draft?.marks ?? {}).filter(([stepId]) => held.has(stepId)))
  return { marks, attempt: draft?.attempt ?? null }
}

/*
 * The attempt to send `outcomes` with. While the outcomes are those of an unanswered attempt, that
 * one is sent again unchanged, so the server replays its result if it had arrived after all. Other
 * outcomes need a new operation id: the server refuses a reused one.
 */
export function attemptFor(
  previous: RecordingAttempt | null,
  outcomes: ReturnType<typeof markedOutcomes>,
  fresh: () => Pick<RecordingAttempt, 'operationId' | 'reportedAt'>
): RecordingAttempt {
  const request = JSON.stringify(outcomes)
  return previous?.request === request ? previous : { request, ...fresh() }
}

export interface SourceGroup {
  key: string
  /* Where the objects are taken from; null for to-dos. */
  label: string | null
  steps: DisplayTaskStep[]
}

/*
 * Steps by the place their object is taken from, so that one visit to a tank reads top to bottom.
 * Groups appear in the order of their first step, and steps keep their order within a group.
 */
export function groupBySource(steps: DisplayTaskStep[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>()
  for (const step of steps) {
    const { key, label } = sourceOf(step)
    const group = groups.get(key) ?? { key, label, steps: [] }
    group.steps.push(step)
    groups.set(key, group)
  }
  return [...groups.values()]
}

function sourceOf({ payload }: DisplayTaskStep): Pick<SourceGroup, 'key' | 'label'> {
  if (payload.kind !== 'inventory') return { key: 'todo', label: null }
  const parent = payload.targetLocation?.parent
  const path = payload.target.pathLabel
  if (!parent) return { key: `path:${path}`, label: path || 'Location unknown' }
  // The recorded path is longer, but only trustworthy while the object has not moved since.
  return { key: `${parent.kind}:${parent.slug}`, label: path.endsWith(parent.name) ? path : parent.name }
}
