/*
 * Integration tests for objects that exist only in a task's plan: registering them together with
 * their `place` step, retrying and rolling that back, and using a planned container as the
 * destination of further steps. Runs against the isolated test CouchDB.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { couchDB } from '../../server/database/couchdb'
import { UserService } from '../../server/crud/users.server'
import { EquipmentService } from '../../server/crud/inventory/equipment.server'
import { ContainerService } from '../../server/crud/inventory/containers.server'
import { ItemService } from '../../server/crud/inventory/items.server'
import { TaskService } from '../../server/crud/tasks/tasks.server'
import { TaskStepService } from '../../server/crud/tasks/steps.server'
import { TaskActivationService } from '../../server/crud/tasks/activation.server'
import { addNewObject, planningMoveTargets } from '../../server/crud/tasks/plannedObjects.server'
import { deleteTask } from '../../server/crud/tasks/deletion.server'
import { operationDocId } from '../../server/crud/tasks/operations.server'
import { TaskConflictError, TaskValidationError } from '../../server/crud/tasks/common'
import { type AddNewObjectSchemaInput, addNewObjectSchema } from '../../schemas/tasks/steps'
import type { TaskDestinationInput } from '../../schemas/tasks/common'
import type { Container, InventoryItem, StorageEquipment } from '../../types/inventory'
import type { TaskStepDocument } from '../../types/productivity'
import type { FirnUser } from '../../types/auth'
import { cleanupFixture, setupBaseFixture } from './fixtures'
import { recordAllDone } from './task-helpers'

const createdIds: string[] = []
const createdTaskIds: string[] = []
const usedOpIds: string[] = []

let owner: FirnUser
let colleague: FirnUser
let freezer: StorageEquipment
let shelfBox: Container

const RUN_ID = Math.random().toString(36).slice(2, 10)
let opSeq = 0
function opId(): string {
  const id = `OP-NEW-${RUN_ID}-${opSeq++}`
  usedOpIds.push(id)
  return id
}

beforeAll(async () => {
  const base = await setupBaseFixture()
  owner = base.user
  createdIds.push(...base.createdIds)
  const other = await UserService.createUserByAdmin({
    googleGivenName: 'Colleague', googleFamilyName: 'Newcomer', googleEmail: `bctest-new-${RUN_ID}@scilifelab.se`, isAdmin: false
  })
  colleague = other!
  createdIds.push(colleague._id)
  freezer = await EquipmentService.createEquipment({
    parentSlug: base.room.slug,
    equipmentType: 'Freezer',
    name: 'NEWTEST Freezer',
    capacity: [{ type: 'Compartment', capacity: 10 }],
    itemCapacity: [{ category: 'cryovial', capacity: 20 }],
    temperatureCategory: 'deep_freezer'
  })
  createdIds.push(freezer._id)
  shelfBox = await ContainerService.createContainer({
    containerType: 'Compartment', classification: 'Sample', name: 'NEWTEST Shelf',
    parentSlug: freezer.slug, parentKind: 'equipment',
    capacity: [{ layout: 'grid', childKind: 'item', type: 'cryovial', rows: 2, columns: 2, levels: 1 }]
  }, owner)
  createdIds.push(shelfBox._id)
})

afterAll(async () => {
  for (const taskId of createdTaskIds) {
    for (const step of await TaskService.getStepsForTask(taskId)) createdIds.push(step._id)
    const activations = await couchDB.queryView<[string, string], null, { _id: string }>('firn-tasks', 'activations_by_task', {
      startkey: [taskId, ''], endkey: [taskId, '￰'], include_docs: true
    })
    for (const row of activations.rows) if (row.doc) createdIds.push(row.doc._id)
  }
  for (const id of usedOpIds) createdIds.push(operationDocId(id), `item-op-${id}`, `container-op-${id}`)
  await cleanupFixture(createdIds)
})

async function makeTask(title: string): Promise<{ slug: string, taskId: string }> {
  const task = await TaskService.createTask(owner, { title })
  createdIds.push(task._id)
  createdTaskIds.push(task._id)
  return { slug: task.slug, taskId: task._id }
}

function inFreezer(): TaskDestinationInput {
  return { kind: 'equipment', slug: freezer.slug }
}

function newVial(destination: TaskDestinationInput, operationId = opId()): AddNewObjectSchemaInput {
  return addNewObjectSchema.parse({
    operationId,
    object: { kind: 'item', definition: { category: 'cryovial', name: 'NEWTEST Vial' } },
    destination
  })
}

function newBox(destination: TaskDestinationInput, operationId = opId()): AddNewObjectSchemaInput {
  return addNewObjectSchema.parse({
    operationId,
    object: {
      kind: 'container',
      definition: {
        containerType: 'Compartment', classification: 'Sample', name: 'NEWTEST Box',
        capacity: [{ layout: 'count', childKind: 'item', type: 'cryovial', capacity: 5 }]
      }
    },
    destination
  })
}

/* The object a place step is about. */
async function targetOf<T extends Container | InventoryItem>(step: TaskStepDocument): Promise<T> {
  if (step.payload.kind !== 'inventory') throw new Error('Expected an inventory step.')
  return (await couchDB.getDocument<T>(step.payload.target.ref.id))!
}

async function compartmentsStored(): Promise<number> {
  const doc = await EquipmentService.getEquipmentBySlug(freezer.slug)
  return doc!.capacity!.find(entry => entry.type === 'Compartment')!.stored
}

describe('planning a new object', () => {
  it('registers it as expected, stored nowhere, and plans its placement', async () => {
    const task = await makeTask('NEWTEST register')
    const stored = await compartmentsStored()

    const step = await addNewObject(owner, task.slug, newBox(inFreezer()))

    expect(step.payload).toMatchObject({ kind: 'inventory', action: 'place', targetKind: 'container' })
    expect(await targetOf<Container>(step)).toMatchObject({ status: 'awaiting_placement', parent: null, reservations: null })
    expect(await compartmentsStored()).toBe(stored)
  })

  it('adds nothing when the same request is sent again', async () => {
    const task = await makeTask('NEWTEST replay')
    const input = newVial(inFreezer())

    const first = await addNewObject(owner, task.slug, input)
    const again = await addNewObject(owner, task.slug, input)

    expect(again.stepId).toBe(first.stepId)
    expect(await TaskService.getStepsForTask(task.taskId)).toHaveLength(1)
    await expect(addNewObject(owner, task.slug, newVial({ kind: 'container', slug: shelfBox.slug }, input.operationId)))
      .rejects.toThrow(TaskConflictError)
  })

  it('resumes an interrupted run instead of registering twice', async () => {
    const task = await makeTask('NEWTEST resume')
    const input = newVial(inFreezer())
    const first = await addNewObject(owner, task.slug, input)
    const object = await targetOf(first)

    // As if the process had died before the operation was recorded as done.
    const forget = async () => {
      const op = await couchDB.getDocument<{ _id: string, _rev: string }>(operationDocId(input.operationId))
      await couchDB.deleteDocument(op!._id, op!._rev)
    }
    await forget()
    expect((await addNewObject(owner, task.slug, input)).stepId).toBe(first.stepId)

    // As if it had died between registering the object and adding its step.
    await TaskStepService.removePlannedStep(owner, task.slug, first.stepId)
    await forget()
    const resumed = await addNewObject(owner, task.slug, input)
    expect((await targetOf(resumed))._rev).toBe(object._rev)
  })

  it('leaves nothing behind when the step cannot be added', async () => {
    const task = await makeTask('NEWTEST rollback')
    const cell: TaskDestinationInput = { kind: 'container', slug: shelfBox.slug, position: { row: 1, column: 1 } }
    await addNewObject(owner, task.slug, newVial(cell))
    const refused = newVial(cell)

    await expect(addNewObject(owner, task.slug, refused)).rejects.toThrow(/already puts something into slot A1/)

    expect(await couchDB.getDocument(`item-op-${refused.operationId}`)).toBeNull()
    expect(await TaskService.getStepsForTask(task.taskId)).toHaveLength(1)
    // The same request runs again once the cell is free.
    const [taken] = await TaskService.getStepsForTask(task.taskId)
    await TaskStepService.removePlannedStep(owner, task.slug, taken!.stepId)
    expect((await addNewObject(owner, task.slug, refused)).payload).toMatchObject({ action: 'place' })
  })

  it('refuses a destination that could never take the object, before registering it', async () => {
    const task = await makeTask('NEWTEST refusals')
    const warm = addNewObjectSchema.parse({
      operationId: opId(),
      object: { kind: 'item', definition: { category: 'cryovial', name: 'NEWTEST Warm', temperatureCategory: 'ambient' } },
      destination: inFreezer()
    })
    const outside = newVial({ kind: 'container', slug: shelfBox.slug, position: { row: 3, column: 1 } })
    const wrongType = newBox({ kind: 'container', slug: shelfBox.slug })

    await expect(addNewObject(owner, task.slug, warm)).rejects.toThrow(/same temperature/)
    await expect(addNewObject(owner, task.slug, outside)).rejects.toThrow(/outside the grid/)
    await expect(addNewObject(owner, task.slug, wrongType)).rejects.toThrow(/does not accept containers/)
    for (const { operationId, object } of [warm, outside, wrongType]) {
      expect(await couchDB.getDocument(`${object.kind}-op-${operationId}`)).toBeNull()
    }
  })

  it('is refused to someone who may not plan the task', async () => {
    const task = await makeTask('NEWTEST stranger')
    const input = newVial(inFreezer())
    await expect(addNewObject(colleague, task.slug, input)).rejects.toThrow()
    expect(await couchDB.getDocument(`item-op-${input.operationId}`)).toBeNull()
  })
})

describe('a planned container as a destination', () => {
  it('takes content only in the task that is going to place it', async () => {
    const task = await makeTask('NEWTEST owning')
    const box = await targetOf<Container>(await addNewObject(owner, task.slug, newBox(inFreezer())))
    const other = await makeTask('NEWTEST other')

    await expect(addNewObject(owner, other.slug, newVial({ kind: 'container', slug: box.slug })))
      .rejects.toThrow(TaskValidationError)
  })

  it('is offered while planning, but not for itself or for what it goes into', async () => {
    const task = await makeTask('NEWTEST targets')
    const outer = await targetOf<Container>(await addNewObject(owner, task.slug, newBox(inFreezer())))
    const vial = await ItemService.createItem({
      category: 'cryovial', name: 'NEWTEST Stored', parentSlug: freezer.slug, parentKind: 'equipment'
    }, owner)
    createdIds.push(vial._id)

    const forVial = await planningMoveTargets(owner, task.slug, { targetKind: 'item', slugs: [vial.slug] })
    expect(forVial.find(target => target.slug === outer.slug)).toMatchObject({ kind: 'container', free: 5, planned: true })
    expect(forVial.find(target => target.slug === shelfBox.slug)?.planned).toBeUndefined()
    // The inventory itself knows nothing of it.
    expect((await ItemService.getMoveTargetsForItems([vial.slug])).some(target => target.slug === outer.slug)).toBe(false)

    const forItself = await planningMoveTargets(owner, task.slug, { targetKind: 'container', slugs: [outer.slug] })
    expect(forItself.some(target => target.slug === outer.slug)).toBe(false)
  })

  it('makes steps into it depend on its placement, through activation and confirmation', async () => {
    const task = await makeTask('NEWTEST chain')
    const placeBox = await addNewObject(owner, task.slug, newBox(inFreezer()))
    const box = await targetOf<Container>(placeBox)
    const placeVial = await addNewObject(owner, task.slug, newVial({ kind: 'container', slug: box.slug }))
    const stored = await ItemService.createItem({
      category: 'cryovial', name: 'NEWTEST Mover', parentSlug: freezer.slug, parentKind: 'equipment'
    }, owner)
    createdIds.push(stored._id)
    const [move] = await TaskStepService.addSteps(owner, task.slug, [{
      payload: {
        kind: 'inventory', action: 'move', target: { kind: 'item', slug: stored.slug },
        destination: { kind: 'container', slug: box.slug }
      }
    }])
    expect(placeVial.dependsOn).toEqual([placeBox.stepId])
    expect(move!.dependsOn).toEqual([placeBox.stepId])
    // The prerequisite cannot be taken away while the destination stays.
    expect((await TaskStepService.setDependencies(owner, task.slug, move!.stepId, [])).dependsOn).toEqual([placeBox.stepId])
    await expect(TaskStepService.removePlannedStep(owner, task.slug, placeBox.stepId))
      .rejects.toThrow('This step is required by #2, #3. Remove those steps, or change their prerequisites or destination, first.')

    await TaskService.finalizeTask(owner, task.slug)
    const operationId = opId()
    const activation = await TaskActivationService.activateSteps(owner, task.slug, {
      stepIds: [placeVial.stepId, move!.stepId], operationId
    })
    expect(activation.steps).toHaveLength(3)
    const result = await recordAllDone(owner, task.slug, {
      activationId: activation.activationId, operationId: opId(), source: 'online'
    })

    expect(result.results.map(r => [r.status, r.message])).toEqual(Array(3).fill(['completed', null]))
    expect(await ContainerService.getContainerBySlug(box.slug)).toMatchObject({ status: 'available', reservations: null })
    expect((await ItemService.getItemsByParent(box._id, 'container')).map(item => item.name).sort())
      .toEqual(['NEWTEST Mover', 'NEWTEST Vial'])
  })
})

describe('the arrival date of a planned placement', () => {
  it('is stamped from the reported day when an undated new item is placed', async () => {
    const task = await makeTask('NEWTEST arrival')
    const undated = await addNewObject(owner, task.slug, newVial(inFreezer()))
    const dated = await addNewObject(owner, task.slug, addNewObjectSchema.parse({
      operationId: opId(),
      object: { kind: 'item', definition: { category: 'cryovial', name: 'NEWTEST Dated', arrivalDate: '2026-01-15' } },
      destination: inFreezer()
    }))
    const box = await addNewObject(owner, task.slug, newBox(inFreezer()))
    expect([undated, dated, box].map(step => step.payload.kind === 'inventory' && step.payload.action === 'place'
      && step.payload.stampArrivalDate)).toEqual([true, false, false])

    await TaskService.finalizeTask(owner, task.slug)
    const activation = await TaskActivationService.activateSteps(owner, task.slug, {
      stepIds: [undated.stepId, dated.stepId], operationId: opId()
    })
    // 23:30 UTC on 31 March is already 1 April in Stockholm.
    await recordAllDone(owner, task.slug, {
      activationId: activation.activationId, operationId: opId(), source: 'paper', reportedAt: '2026-03-31T23:30:00Z'
    })

    expect((await targetOf<InventoryItem>(undated)).arrivalDate).toBe('2026-04-01')
    expect((await targetOf<InventoryItem>(dated)).arrivalDate).toBe('2026-01-15')
  })

  it('is refused for a container', async () => {
    const task = await makeTask('NEWTEST arrival box')
    const box = await targetOf<Container>(await addNewObject(owner, task.slug, newBox(inFreezer())))
    const other = await makeTask('NEWTEST arrival box again')
    await expect(TaskStepService.addSteps(owner, other.slug, [{
      payload: {
        kind: 'inventory', action: 'place', target: { kind: 'container', slug: box.slug },
        destination: inFreezer(), stampArrivalDate: true
      }
    }])).rejects.toThrow('Only items have an arrival date')
  })
})

describe('deleting a task', () => {
  async function exists(id: string): Promise<boolean> {
    return (await couchDB.getDocument(id)) !== null
  }

  async function operationIdsOf(taskId: string): Promise<string[]> {
    const rows = (await couchDB.queryView<string, null>('firn-tasks', 'operations_by_task', { key: taskId })).rows
    return rows.map(row => row.id).filter((id): id is string => !!id)
  }

  it('removes a draft with its steps, operations and the objects it never received', async () => {
    const task = await makeTask('NEWTEST delete draft')
    const place = await addNewObject(owner, task.slug, newVial(inFreezer()))
    const vial = await targetOf<InventoryItem>(place)
    const operations = await operationIdsOf(task.taskId)
    expect(operations.length).toBeGreaterThan(0)

    await deleteTask(owner, task.slug)

    expect(await exists(task.taskId)).toBe(false)
    expect(await exists(place._id)).toBe(false)
    expect(await exists(vial._id)).toBe(false)
    for (const id of operations) expect(await exists(id)).toBe(false)
  })

  it('refuses an open task, and deletes it once cancelled', async () => {
    const task = await makeTask('NEWTEST delete open')
    const place = await addNewObject(owner, task.slug, newBox(inFreezer()))
    await TaskService.finalizeTask(owner, task.slug)

    await expect(deleteTask(owner, task.slug)).rejects.toThrow(/cancel the task/i)
    await expect(deleteTask(colleague, task.slug)).rejects.toThrow()

    await TaskService.cancelTask(owner, task.slug)
    await deleteTask(owner, task.slug)

    expect(await exists(task.taskId)).toBe(false)
    expect(await exists(place.payload.kind === 'inventory' ? place.payload.target.ref.id : '')).toBe(false)
  })

  it('completes a task once all its work is recorded, and keeps what it received when deleted', async () => {
    const task = await makeTask('NEWTEST delete completed')
    const place = await addNewObject(owner, task.slug, newBox(inFreezer()))
    const box = await targetOf<Container>(place)
    await TaskService.finalizeTask(owner, task.slug)
    const activation = await TaskActivationService.activateSteps(owner, task.slug, {
      stepIds: [place.stepId], operationId: opId()
    })
    await recordAllDone(owner, task.slug, { activationId: activation.activationId, operationId: opId(), source: 'online' })

    const completed = await TaskService.getTaskDocBySlug(task.slug)
    expect(completed).toMatchObject({ status: 'completed' })
    expect(completed!.completedAt).not.toBeNull()
    const activationDoc = (await couchDB.queryView<[string, string], null>('firn-tasks', 'activations_by_task', {
      startkey: [task.taskId, ''], endkey: [task.taskId, '￰']
    })).rows[0]!.id!

    await deleteTask(owner, task.slug)

    expect(await exists(task.taskId)).toBe(false)
    expect(await exists(activationDoc)).toBe(false)
    expect(await ContainerService.getContainerBySlug(box.slug)).toMatchObject({ status: 'available' })
  })

  it('leaves a task open when none of its steps was completed', async () => {
    const task = await makeTask('NEWTEST nothing done')
    const place = await addNewObject(owner, task.slug, newVial(inFreezer()))
    await TaskService.finalizeTask(owner, task.slug)
    const vial = await targetOf<InventoryItem>(place)

    // Deleting the expected object cancels its only step; nothing was done, so nothing completes.
    await ItemService.deleteItem({ itemSlug: [vial.slug] }, owner)

    expect(await TaskService.getTaskDocBySlug(task.slug)).toMatchObject({ status: 'open', completedAt: null })
  })
})
