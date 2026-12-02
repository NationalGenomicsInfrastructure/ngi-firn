/*
 * Unit test of the planning session: how the stored value is read, and which tRPC calls are refused
 * while a tab plans a task. Pure, but kept with the other task tests so it runs in the same suite.
 */
import { describe, expect, it } from 'vitest'

import { isBlockedWhilePlanning, planningSessionSerializer } from '../../app/utils/tasks/planningSession'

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
