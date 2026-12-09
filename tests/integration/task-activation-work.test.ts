/*
 * Integration tests for what the execution views read: the caller's own unfinished activations, the
 * actions offered on tasks and activations per role, and the display fields of held steps. Each
 * offered action is checked against the procedure that accepts it. Runs against the isolated test
 * CouchDB.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { couchDB } from '../../server/database/couchdb'
import { UserService } from '../../server/crud/users.server'
import { EquipmentService } from '../../server/crud/inventory/equipment.server'
import { ContainerService } from '../../server/crud/inventory/containers.server'
import { ItemService } from '../../server/crud/inventory/items.server'
import { TaskService } from '../../server/crud/tasks/tasks.server'
import { TaskStepService } from '../../server/crud/tasks/steps.server'
import { TaskActivationService } from '../../server/crud/tasks/activation.server'
import { TaskExecutionService } from '../../server/crud/tasks/execution.server'
import { TaskRecoveryService } from '../../server/crud/tasks/recovery.server'
import { operationDocId } from '../../server/crud/tasks/operations.server'
import type { StepPayloadInput } from '../../schemas/tasks/steps'
import type { Container, InventoryItem } from '../../types/inventory'
import type { FirnUser } from '../../types/auth'
import { cleanupFixture, setupBaseFixture } from './fixtures'

const createdIds: string[] = []
const createdTaskIds: string[] = []
const usedOpIds: string[] = []

let owner: FirnUser
let responsible: FirnUser
let viewer: FirnUser
let grid: Container

const RUN_ID = Math.random().toString(36).slice(2, 10)
let opSeq = 0
function opId(): string {
  const id = `OP-WORK-${RUN_ID}-${opSeq++}`
  usedOpIds.push(id)
  return id
}

async function makeUser(label: string): Promise<FirnUser> {
  const user = await UserService.createUserByAdmin({
    googleGivenName: label, googleFamilyName: 'WorkTester',
    googleEmail: `bctest-work-${label.toLowerCase()}-${RUN_ID}@scilifelab.se`, isAdmin: false
  })
  createdIds.push(user!._id)
  return user!
}

async function makeVial(name: string, position: { row: number, column: number, level: number }): Promise<InventoryItem> {
  const vial = await ItemService.createItem({ category: 'cryovial', name, parentSlug: grid.slug, parentKind: 'container' }, owner)
  createdIds.push(vial._id)
  await ItemService.moveItem({ itemSlug: [vial.slug], newParentSlug: grid.slug, newParentKind: 'container', position }, owner)
  return vial
}

const note = (title: string): StepPayloadInput => ({ kind: 'text', title })

async function makeTask(title: string, payloads: StepPayloadInput[], options: { dueDate?: string } = {}) {
  const task = await TaskService.createTask(owner, { title, dueDate: options.dueDate })
  createdIds.push(task._id)
  createdTaskIds.push(task._id)
  const steps = await TaskStepService.addSteps(owner, task.slug, payloads.map(payload => ({ payload })))
  await TaskService.setSharing(owner, task.slug, { responsibleFirnIds: [responsible.firnId], viewerFirnIds: [viewer.firnId] })
  return { slug: task.slug, taskId: task._id, ids: steps.map(step => step.stepId) }
}

async function activateAll(task: { slug: string, ids: string[] }, actor: FirnUser) {
  await TaskService.finalizeTask(owner, task.slug)
  return TaskActivationService.activateSteps(actor, task.slug, { stepIds: task.ids, operationId: opId() })
}

const taskActions = async (slug: string, actor: FirnUser) => {
  const task = await TaskService.requireReadableTask(actor, slug)
  return (await TaskService.toDisplayTask(task, actor, await TaskService.getStepsForTask(task._id))).actions
}

const offered = async (slug: string, activationId: string, actor: FirnUser) =>
  Object.keys((await TaskActivationService.getActivation(actor, slug, activationId)).actions).sort()

const mine = async (actor: FirnUser) => (await TaskActivationService.listMine(actor)).map(entry => entry.activationId)

beforeAll(async () => {
  const base = await setupBaseFixture()
  owner = base.user
  createdIds.push(...base.createdIds)
  responsible = await makeUser('Responsible')
  viewer = await makeUser('Viewer')
  const freezer = await EquipmentService.createEquipment({
    parentSlug: base.room.slug, equipmentType: 'Freezer', name: 'WORKTEST Freezer',
    capacity: [{ type: 'Compartment', capacity: 5 }],
    itemCapacity: [{ category: 'cryovial', capacity: 5 }],
    temperatureCategory: 'deep_freezer'
  })
  createdIds.push(freezer._id)
  grid = await ContainerService.createContainer({
    containerType: 'Compartment', classification: 'Sample', name: 'WORKTEST Grid',
    parentSlug: freezer.slug, parentKind: 'equipment',
    capacity: [{ layout: 'grid', childKind: 'item', type: 'cryovial', rows: 3, columns: 3, levels: 1 }]
  }, owner)
  createdIds.push(grid._id)
})

afterAll(async () => {
  for (const taskId of createdTaskIds) {
    for (const step of await TaskService.getStepsForTask(taskId)) createdIds.push(step._id)
    const activations = await couchDB.queryView<[string, string], null, { _id: string }>('firn-tasks', 'activations_by_task', {
      startkey: [taskId, ''], endkey: [taskId, '￰'], include_docs: true
    })
    for (const row of activations.rows) if (row.doc) createdIds.push(row.doc._id)
  }
  createdIds.push(...usedOpIds.map(operationDocId))
  await cleanupFixture(createdIds)
})

describe('the activate action', () => {
  it('is offered to those who may carry the task out, blocked while it is a draft', async () => {
    const task = await makeTask('WORKTEST activate', [note('Label')])
    expect((await taskActions(task.slug, owner)).activate?.blockedReason).toBe('Finalize the task first to activate it.')
    expect((await taskActions(task.slug, viewer)).activate).toBeUndefined()
    await expect(TaskActivationService.activateSteps(owner, task.slug, { stepIds: task.ids, operationId: opId() }))
      .rejects.toThrow('Only an open task can be activated.')

    await TaskService.finalizeTask(owner, task.slug)
    expect((await taskActions(task.slug, responsible)).activate).toEqual({ blockedReason: null })
    await TaskService.cancelTask(owner, task.slug)
    expect((await taskActions(task.slug, owner)).activate).toBeUndefined()
  })
})

describe('activation actions', () => {
  it('differ between executor, owner, other members and viewers, and follow the state', async () => {
    const task = await makeTask('WORKTEST actions', [note('First')])
    const activation = await activateAll(task, responsible)
    const id = activation.activationId
    expect(Object.keys(activation.actions).sort()).toEqual(['cancel', 'handover', 'record'])
    expect(activation.actions.handover?.blockedReason).toBeNull()
    expect(await offered(task.slug, id, owner)).toEqual(['cancel'])
    expect(await offered(task.slug, id, viewer)).toEqual([])

    const dirty = await TaskRecoveryService.cancelActivation(owner, task.slug, {
      activationId: id, operationId: opId(), reason: 'Done by hand',
      declarations: [{ stepId: task.ids[0]!, physicallyPerformed: true }]
    })
    expect(Object.keys(dirty.actions).sort()).toEqual(['cancel', 'reconcile'])
    expect(await offered(task.slug, id, responsible)).toEqual(['cancel', 'reconcile'])

    const settled = await TaskRecoveryService.reconcile(owner, task.slug, {
      activationId: id, operationId: opId(), resolutions: [{ stepId: task.ids[0]!, result: 'skipped' }]
    })
    expect(settled.actions).toEqual({})
  })

  it('blocks handing over when there is nobody to take the work', async () => {
    const task = await TaskService.createTask(owner, { title: 'WORKTEST alone' })
    createdIds.push(task._id)
    createdTaskIds.push(task._id)
    const steps = await TaskStepService.addSteps(owner, task.slug, [{ payload: note('Alone') }])
    const activation = await activateAll({ slug: task.slug, ids: [steps[0]!.stepId] }, owner)
    expect(activation.actions.handover?.blockedReason).toContain('nobody to hand this work to')
  })

  it('keeps offering cancel while an interrupted cancellation left a released step held', async () => {
    const task = await makeTask('WORKTEST interrupted', [note('Stuck')])
    const { activationId } = await activateAll(task, owner)
    const stepDocId = (await TaskService.getStepsForTask(task.taskId))[0]!._id
    const original = couchDB.updateDocument.bind(couchDB)
    const spy = vi.spyOn(couchDB, 'updateDocument').mockImplementation(async (id, doc, rev) => {
      if (id === stepDocId) throw new Error('Simulated database failure')
      return original(id, doc as never, rev)
    })
    const request = { activationId, reason: 'Interrupted', declarations: [{ stepId: task.ids[0]!, physicallyPerformed: false }] }
    try {
      await expect(TaskRecoveryService.cancelActivation(owner, task.slug, { ...request, operationId: opId() })).rejects.toThrow('Simulated')
    }
    finally {
      spy.mockRestore()
    }
    // Something else closes the activation, as a refresh over its remaining members would.
    const doc = (await couchDB.queryView<[string, string], null, { _id: string, _rev: string }>('firn-tasks', 'activations_by_task', {
      startkey: [task.taskId, ''], endkey: [task.taskId, '￰'], include_docs: true
    })).rows[0]!.doc!
    await couchDB.updateDocument(doc._id, { ...doc, state: 'cancelled' }, doc._rev)

    expect(await offered(task.slug, activationId, owner)).toEqual(['cancel'])
    const retried = await TaskRecoveryService.cancelActivation(owner, task.slug, { ...request, declarations: [], operationId: opId() })
    expect(retried.actions).toEqual({})
  })
})

describe('my activations', () => {
  it('lists the unfinished work I execute, most pressing task first', async () => {
    const later = await makeTask('WORKTEST later', [note('Later')])
    const soon = await makeTask('WORKTEST soon', [note('Soon')], { dueDate: '2030-01-01' })
    const first = await activateAll(later, responsible)
    const second = await activateAll(soon, responsible)

    const listed = (await TaskActivationService.listMine(responsible)).filter(entry => [later.slug, soon.slug].includes(entry.taskSlug))
    expect(listed.map(entry => entry.activationId)).toEqual([second.activationId, first.activationId])
    expect(listed[0]).toMatchObject({ task: { title: 'WORKTEST soon' }, actions: { record: { blockedReason: null } } })
    expect(await mine(owner)).not.toContain(first.activationId)

    await TaskExecutionService.recordOutcomes(responsible, soon.slug, {
      activationId: second.activationId, operationId: opId(), source: 'scanner',
      outcomes: [{ stepId: soon.ids[0]!, result: 'completed' }]
    })
    await TaskRecoveryService.cancelActivation(responsible, later.slug, {
      activationId: first.activationId, operationId: opId(), reason: 'By hand',
      declarations: [{ stepId: later.ids[0]!, physicallyPerformed: true }]
    })
    const after = await mine(responsible)
    expect(after).not.toContain(second.activationId)
    // Work awaiting reconciliation is still unfinished.
    expect(after).toContain(first.activationId)
  })
})

describe('held steps', () => {
  it('say where to fetch the object from, until they are resolved', async () => {
    const vial = await makeVial('WORKTEST Located', { row: 2, column: 3, level: 1 })
    const task = await makeTask('WORKTEST location', [
      { kind: 'inventory', action: 'consign', target: { kind: 'item', slug: vial.slug }, notes: 'To A. Doe' }
    ])
    await TaskService.finalizeTask(owner, task.slug)
    const activation = await TaskActivationService.activateSteps(owner, task.slug, { stepIds: task.ids, operationId: opId() })
    const [send, receipt] = activation.steps
    expect(receipt!.followUpOf).toBe(send!.stepId)
    expect(send!.followUpOf).toBeNull()
    expect(send!.payload).toMatchObject({ targetLocation: { parent: { slug: grid.slug, kind: 'container' }, slot: 'B3' } })

    const result = await TaskExecutionService.recordOutcomes(owner, task.slug, {
      activationId: activation.activationId, operationId: opId(), source: 'online',
      outcomes: [{ stepId: send!.stepId, result: 'completed' }, { stepId: receipt!.stepId, result: 'completed' }]
    })
    expect(result.results.map(r => r.status)).toEqual(['completed', 'completed'])
    expect(result.activation.steps[0]!.payload).toMatchObject({ targetLocation: null })
  })
})
