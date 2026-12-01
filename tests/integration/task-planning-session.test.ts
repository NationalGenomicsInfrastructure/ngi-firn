/*
 * Unit test of the planning session's safety net: which tRPC calls are refused while a tab plans a
 * task. Pure, but kept with the other task tests so it runs in the same suite.
 */
import { describe, expect, it } from 'vitest'

import { isBlockedWhilePlanning } from '../../app/utils/tasks/planningSession'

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
