/*
 * Unit test of the planning session: how the stored value is read, which tRPC calls are refused while
 * a tab plans a task, and which steps the inventory dialogs plan. Pure, but kept with the other task tests so it runs in the same suite.
 */
import { describe, expect, it } from 'vitest'

import { alterationSteps, plannableAlterActions, plannedCells, relocationSteps } from '../../app/utils/tasks/planning'
import { isBlockedWhilePlanning, planningSessionSerializer } from '../../app/utils/tasks/planningSession'
import { addStepsSchema } from '../../schemas/tasks/steps'
import type { DisplayTaskStep } from '../../types/productivity'

describe('planningSessionSerializer', () => {
  it('reads back what it wrote', () => {
    const session = { taskSlug: 'move-samples', title: 'Move samples' }
    expect(planningSessionSerializer.read(planningSessionSerializer.write(session))).toEqual(session)
  })

  it.each(['', 'not json', 'null', '[object Object]', '{"taskSlug":"move-samples"}'])(
    'reads %j as no session', (raw) => {
      expect(planningSessionSerializer.read(raw)).toBeNull()
    })
})

describe('isBlockedWhilePlanning', () => {
  it.each([
    'inventory.items.moveItem',
    'inventory.containers.alterContainer',
    'inventory.items.registerExpectedItem',
    'inventory.projectLinks.linkEntities'
  ])('refuses the inventory write %s', (procedure) => {
    expect(isBlockedWhilePlanning(procedure, 'mutation')).toBe(true)
  })

  it('lets /scan keep applying what was scanned', () => {
    expect(isBlockedWhilePlanning('inventory.barcodes.applyBarcodeScan', 'mutation')).toBe(false)
  })

  it('allows reading the inventory and every task call', () => {
    expect(isBlockedWhilePlanning('inventory.items.getMoveTargets', 'query')).toBe(false)
    expect(isBlockedWhilePlanning('tasks.steps.add', 'mutation')).toBe(false)
    expect(isBlockedWhilePlanning('users.updateProfile', 'mutation')).toBe(false)
  })
})

describe('steps planned from the inventory dialogs', () => {
  it('offer disposal for items only, and no action that needs a destination', () => {
    expect(plannableAlterActions('item')).toEqual(['checkout', 'return', 'consign', 'dispose'])
    expect(plannableAlterActions('container')).toEqual(['checkout', 'return', 'consign'])
  })

  it('are one accepted step per selected object, without an expected status', () => {
    const moves = relocationSteps('move', 'item', ['tube-1', 'tube-2'], { kind: 'container', slug: 'box-1' })
    const consignments = alterationSteps('consign', 'container', ['box-2'], '  To the owner  ')
    const { steps } = addStepsSchema.parse({ steps: [...moves, ...consignments] })

    expect(steps.map(step => step.payload)).toMatchObject([
      { action: 'move', target: { kind: 'item', slug: 'tube-1' }, destination: { slug: 'box-1' } },
      { action: 'move', target: { kind: 'item', slug: 'tube-2' } },
      { action: 'consign', target: { kind: 'container', slug: 'box-2' }, notes: 'To the owner' }
    ])
    expect(steps.every(step => step.payload.kind === 'inventory' && step.payload.expectedStatus === undefined)).toBe(true)
  })
})

describe('plannedCells', () => {
  const move = (slug: string, column: number | null, state = 'planned') => ({
    state,
    payload: {
      kind: 'inventory',
      destination: { parent: { entity: { kind: 'container', slug } }, position: column ? { row: 1, column } : null }
    }
  }) as unknown as DisplayTaskStep

  it('lists the cells open steps target in one container, numbered like the checklist', () => {
    const steps = [move('box-1', 1, 'completed'), move('box-2', 2), move('box-1', null), move('box-1', 3)]
    expect(plannedCells(steps, 'box-1')).toEqual([{ level: 1, row: 1, column: 3, step: 4 }])
  })
})
