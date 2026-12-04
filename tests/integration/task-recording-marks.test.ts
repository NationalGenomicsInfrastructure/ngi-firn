/*
 * The client's recording ticks (app/utils/tasks/recording.ts): what may be marked done, what a
 * skip takes with it, and what "Mark rest done" leaves alone. Pure logic; the server rules it
 * mirrors are covered in task-execution.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { attemptFor, groupBySource, markRestDone, markStates, markedOutcomes, reconcileDraft } from '../../app/utils/tasks/recording'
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

describe('stored drafts', () => {
  it('drops the ticks of steps that are no longer held', () => {
    const now = { steps: [step('a'), { ...step('b'), state: 'completed' as const }] }
    expect(reconcileDraft({ marks: { a: 'completed', b: 'completed', gone: 'skipped' }, attempt: null }, now).marks).toEqual({ a: 'completed' })
    expect(reconcileDraft(undefined, now)).toEqual({ marks: {}, attempt: null })
  })

  it('resends an unanswered attempt only while the outcomes are the same', () => {
    let id = 0
    const fresh = () => ({ operationId: `op-${++id}`, reportedAt: 'now' })
    const done = [{ stepId: 'a', result: 'completed' as const }]
    const first = attemptFor(null, done, fresh)
    expect(attemptFor(first, [...done], fresh)).toBe(first)
    expect(attemptFor(first, [{ stepId: 'a', result: 'skipped' }], fresh).operationId).toBe('op-2')
  })
})

describe('grouping by source', () => {
  const at = (stepId: string, box: string | null, pathLabel = '') => ({
    ...step(stepId),
    payload: { kind: 'inventory', target: { pathLabel }, targetLocation: box ? { parent: { kind: 'container', slug: box, name: box }, slot: null } : null }
  }) as unknown as DisplayTaskStep
  const todo = (stepId: string) => ({ ...step(stepId), payload: { kind: 'text' } }) as unknown as DisplayTaskStep

  it('collects the steps of one place, in the order the places first appear', () => {
    const groups = groupBySource([at('a', 'Box 1', 'Tank › Box 1'), todo('b'), at('c', 'Box 2', 'Tank › Old box'), at('d', 'Box 1'), at('e', null, 'Shelf')])
    expect(groups.map(group => [group.label, group.steps.map(s => s.stepId)])).toEqual([
      ['Tank › Box 1', ['a', 'd']],
      [null, ['b']],
      // The recorded path no longer leads to where the object is.
      ['Box 2', ['c']],
      ['Shelf', ['e']]
    ])
  })
})
