/*
 * The client's recording ticks (app/utils/tasks/recording.ts): what may be marked done, what a
 * skip takes with it, and what "Mark rest done" leaves alone. Pure logic; the server rules it
 * mirrors are covered in task-execution.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { markRestDone, markStates, markedOutcomes } from '../../app/utils/tasks/recording'
import type { DisplayTaskStep } from '../../types/productivity'

const step = (stepId: string, dependsOn: string[] = [], followUpOf: string | null = null) =>
  ({ stepId, dependsOn, state: 'held', followUpOf }) as unknown as DisplayTaskStep

// b needs a, c needs b, f follows up d, g needs a step a cancellation released.
const activation = {
  steps: [step('a'), step('b', ['a']), step('c', ['b']), step('d'), step('f', ['d'], 'd'), step('g', ['x'])],
  releasedStepIds: ['x']
}

describe('recording ticks', () => {
  it('does not accept a step as done before its prerequisite', () => {
    expect(markStates(activation, { b: 'completed' }).get('b')).toMatchObject({ mark: null, doneBlockedBy: { stepId: 'a', reason: 'unmarked' } })
    expect(markStates(activation, {}).get('g')!.doneBlockedBy).toEqual({ stepId: 'x', reason: 'skipped' })
  })

  it('skips what depends on a skipped step, and only for as long as it is skipped', () => {
    const states = markStates(activation, { a: 'skipped', b: 'completed' })
    for (const id of ['b', 'c']) expect(states.get(id)).toMatchObject({ mark: 'skipped', forced: true })
    expect(markStates(activation, { a: 'completed' }).get('b')!.mark).toBeNull()
  })

  it('marks the rest done, leaving follow-ups and blocked steps alone', () => {
    expect(markedOutcomes(activation, markRestDone(activation, {})).map(o => o.stepId)).toEqual(['a', 'b', 'c', 'd'])
    const reversed = { steps: [step('b', ['a']), step('a')], releasedStepIds: [] }
    expect(markedOutcomes(reversed, markRestDone(reversed, {}))).toHaveLength(2)
  })
})
