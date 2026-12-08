/*
 * Unit tests for the state rules of the task policy and the actions it offers. They are pure
 * functions with no CouchDB dependency; they live here only because this is the configured Vitest
 * include path.
 */
import { describe, it, expect } from 'vitest'
import {
  assertCanEditTask,
  assertCanReleaseResponsibility,
  assertTaskCanBeCancelled,
  assertTaskCanBeDeleted,
  assertTaskCanBeFinalized,
  taskActionsFor
} from '../../server/auth/taskPolicy'
import { ForbiddenError } from '../../server/auth/errors'
import type { FirnUser } from '../../types/auth'
import type { TaskActivationDocument, TaskActivationState, TaskDocument, TaskStatus } from '../../types/productivity'

const member = { _id: 'user:member' } as FirnUser

function task(status: TaskStatus) {
  return {
    status,
    responsibleUsers: [{ db: 'firn', id: member._id, type: 'firnUser' }]
  } as unknown as TaskDocument
}

describe('assertTaskCanBeFinalized', () => {
  it('allows a draft', () => {
    expect(() => assertTaskCanBeFinalized(task('draft'))).not.toThrow()
  })

  it.each(['open', 'completed', 'cancelled'] as const)('refuses a task that is %s', (status) => {
    expect(() => assertTaskCanBeFinalized(task(status))).toThrow(ForbiddenError)
  })
})

describe('assertTaskCanBeCancelled', () => {
  it.each(['draft', 'open'] as const)('allows a task that is %s', (status) => {
    expect(() => assertTaskCanBeCancelled(task(status))).not.toThrow()
  })

  it.each(['completed', 'cancelled'] as const)('refuses a task that is %s', (status) => {
    expect(() => assertTaskCanBeCancelled(task(status))).toThrow(ForbiddenError)
  })
})

describe('assertTaskCanBeDeleted', () => {
  it.each(['draft', 'completed', 'cancelled'] as const)('allows a task that is %s', (status) => {
    expect(() => assertTaskCanBeDeleted(task(status))).not.toThrow()
  })

  it('refuses an open task, which has to be cancelled first', () => {
    expect(() => assertTaskCanBeDeleted(task('open'))).toThrow(/cancel the task/i)
  })
})

describe('assertCanReleaseResponsibility', () => {
  it.each(['draft', 'open'] as const)('allows a responsible user while the task is %s', (status) => {
    expect(() => assertCanReleaseResponsibility(task(status), member)).not.toThrow()
  })

  it.each(['completed', 'cancelled'] as const)('refuses once the task is %s', (status) => {
    expect(() => assertCanReleaseResponsibility(task(status), member)).toThrow(ForbiddenError)
  })

  it('refuses someone who is not responsible', () => {
    const stranger = { _id: 'user:stranger' } as FirnUser
    expect(() => assertCanReleaseResponsibility(task('open'), stranger)).toThrow(/not responsible/i)
  })
})

describe('taskActionsFor', () => {
  const person = (name: string) => ({ _id: `user:${name}`, allowLogin: true, isRetired: false }) as FirnUser
  const ref = (user: FirnUser) => ({ db: 'firn' as const, id: user._id, type: 'firnUser' as const })
  const owner = person('owner')
  const responsible = person('responsible')
  const viewer = person('viewer')
  const outsider = person('outsider')

  function shared(overrides: Partial<TaskDocument> = {}) {
    return {
      status: 'open',
      visibility: 'private',
      managingOwner: { kind: 'user', user: ref(owner) },
      responsibleUsers: [ref(responsible)],
      viewers: [ref(viewer)],
      ...overrides
    } as TaskDocument
  }

  function activation(state: TaskActivationState, executor: FirnUser) {
    return { state, executor: ref(executor) } as Pick<TaskActivationDocument, 'state' | 'executor'>
  }

  const offered = (task: TaskDocument, actor: FirnUser) => Object.keys(taskActionsFor(task, actor, [])).sort()

  it('offers the owner of a draft everything but claiming and releasing', () => {
    expect(offered(shared({ status: 'draft' }), owner)).toEqual(['activate', 'cancel', 'delete', 'edit', 'finalize', 'planSteps', 'setSharing'])
  })

  it('offers the owner of an open task cancelling, but no deleting', () => {
    expect(offered(shared(), owner)).toEqual(['activate', 'cancel', 'edit', 'planSteps', 'setSharing'])
  })

  it.each(['completed', 'cancelled'] as const)('offers the owner of a %s task deleting and editing, no cancelling', (status) => {
    expect(offered(shared({ status }), owner)).toEqual(['delete', 'edit', 'setSharing'])
  })

  it('offers a responsible user releasing, and a viewer of a private task nothing', () => {
    expect(offered(shared(), responsible)).toEqual(['activate', 'releaseResponsibility'])
    expect(offered(shared(), viewer)).toEqual([])
  })

  it('lets only the owner edit details and project links, also of a closed task', () => {
    expect(() => assertCanEditTask(shared(), owner)).not.toThrow()
    expect(() => assertCanEditTask(shared({ status: 'cancelled' }), owner)).not.toThrow()
    expect(() => assertCanEditTask(shared(), responsible)).toThrow(ForbiddenError)
  })

  it('offers nothing to someone who cannot read the task', () => {
    expect(offered(shared(), outsider)).toEqual([])
    expect(offered(shared({ visibility: 'public' }), { ...outsider, isRetired: true })).toEqual([])
  })

  it('offers claiming only while an open public task has nobody responsible', () => {
    const unclaimed = shared({ visibility: 'public', responsibleUsers: [] })
    expect(offered(unclaimed, viewer)).toEqual(['claim'])
    expect(offered(unclaimed, outsider)).toEqual(['claim'])
    expect(offered(shared({ visibility: 'public' }), outsider)).toEqual([])
    expect(offered({ ...unclaimed, status: 'draft' }, outsider)).toEqual([])
  })

  it.each(['active', 'needs_reconciliation'] as const)('blocks closing while an activation is %s', (state) => {
    const actions = taskActionsFor(shared(), owner, [activation(state, owner)])

    expect(actions.cancel?.blockedReason).toMatch(/in progress/i)
    expect(actions.setSharing?.blockedReason).toBeNull()
    // Only drafts and closed tasks can be deleted; the block is checked on its own here.
    expect(taskActionsFor(shared({ status: 'draft' }), owner, [activation(state, owner)]).delete?.blockedReason)
      .toMatch(/in progress/i)
  })

  it.each(['finished', 'cancelled'] as const)('does not block closing after a %s activation', (state) => {
    expect(taskActionsFor(shared(), owner, [activation(state, owner)]).cancel?.blockedReason).toBeNull()
  })

  it('blocks releasing only for the executor of live work', () => {
    const own = taskActionsFor(shared(), responsible, [activation('active', responsible)])
    const ownersWork = taskActionsFor(shared(), responsible, [activation('active', owner)])

    expect(own.releaseResponsibility?.blockedReason).toMatch(/hand the activation over/i)
    expect(ownersWork.releaseResponsibility?.blockedReason).toBeNull()
  })
})
