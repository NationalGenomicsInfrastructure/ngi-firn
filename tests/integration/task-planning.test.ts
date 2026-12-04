/*
 * Integration tests for planning a task's steps: what the owner is offered and may change, the
 * place and consign actions from planning to confirmation, the receipt to-do following a
 * consignment, and the status check at activation. Runs against the isolated test CouchDB.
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
import { TaskExecutionService } from '../../server/crud/tasks/execution.server'
import { operationDocId } from '../../server/crud/tasks/operations.server'
import { stepPayloadInputSchema, type StepPayloadInput } from '../../schemas/tasks/steps'
import { stepTexts, toStepPayloadInput } from '../../app/utils/tasks/steps'
import type { Container, InventoryItem } from '../../types/inventory'
import type { FirnUser } from '../../types/auth'
import { cleanupFixture, setupBaseFixture } from './fixtures'
import { recordAllDone } from './task-helpers'

const createdIds: string[] = []
const createdTaskIds: string[] = []
const usedOpIds: string[] = []

let owner: FirnUser
let colleague: FirnUser
let box: Container

const RUN_ID = Math.random().toString(36).slice(2, 10)
let opSeq = 0
function opId(): string {
  const id = `OP-PLAN-${RUN_ID}-${opSeq++}`
  usedOpIds.push(id)
  return id
}

beforeAll(async () => {
  const base = await setupBaseFixture()
  owner = base.user
  createdIds.push(...base.createdIds)
  const other = await UserService.createUserByAdmin({
    googleGivenName: 'Colleague', googleFamilyName: 'Planner', googleEmail: `bctest-plan-${RUN_ID}@scilifelab.se`, isAdmin: false
  })
  colleague = other!
  createdIds.push(colleague._id)
  const freezer = await EquipmentService.createEquipment({
    parentSlug: base.room.slug,
    equipmentType: 'Freezer',
    name: 'PLANTEST Freezer',
    capacity: [{ type: 'Compartment', capacity: 4 }],
    itemCapacity: [{ category: 'cryovial', capacity: 20 }],
    temperatureCategory: 'deep_freezer'
  })
  createdIds.push(freezer._id)
  box = await ContainerService.createContainer({
    containerType: 'Compartment', classification: 'Sample', name: 'PLANTEST Box',
    parentSlug: freezer.slug, parentKind: 'equipment',
    capacity: [{ layout: 'count', childKind: 'item', type: 'cryovial', capacity: 20 }]
  }, owner)
  createdIds.push(box._id)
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

async function makeVial(name: string): Promise<InventoryItem> {
  const vial = await ItemService.createItem({ category: 'cryovial', name, parentSlug: box.slug, parentKind: 'container' }, owner)
  createdIds.push(vial._id)
  return vial
}

async function expectVial(name: string): Promise<InventoryItem> {
  const vial = await ItemService.registerExpectedItem({ category: 'cryovial', name }, owner)
  createdIds.push(vial._id)
  return vial
}

async function makeTask(title: string, payloads: StepPayloadInput[] = []) {
  const task = await TaskService.createTask(owner, { title })
  createdIds.push(task._id)
  createdTaskIds.push(task._id)
  const steps = await TaskStepService.addSteps(owner, task.slug, payloads.map(payload => ({ payload })))
  return { slug: task.slug, steps }
}

async function activate(slug: string, stepIds: string[]) {
  return TaskActivationService.activateSteps(owner, slug, { stepIds, operationId: opId() })
}

const todo = (title: string): StepPayloadInput => ({ kind: 'text', title })
const onItem = (action: 'checkout' | 'return', item: InventoryItem): StepPayloadInput =>
  ({ kind: 'inventory', action, target: { kind: 'item', slug: item.slug } })
const place = (item: InventoryItem): StepPayloadInput => ({
  kind: 'inventory', action: 'place', target: { kind: 'item', slug: item.slug },
  destination: { kind: 'container', slug: box.slug, position: null }
})
const consign = (item: InventoryItem): StepPayloadInput =>
  ({ kind: 'inventory', action: 'consign', target: { kind: 'item', slug: item.slug }, notes: 'To A. Doe' })

describe('Offered step actions', () => {
  it('offers editing to the owner and blocks removing a prerequisite', async () => {
    const { slug, steps } = await makeTask('PLANTEST actions', [todo('first'), todo('second')])
    await TaskStepService.setDependencies(owner, slug, steps[1]!.stepId, [steps[0]!.stepId])

    const [first, second] = await TaskStepService.listSteps(owner, slug)
    expect(first!.actions?.edit).toEqual({ blockedReason: null })
    expect(first!.actions?.remove?.blockedReason).toContain('#2')
    expect(second!.actions?.remove).toEqual({ blockedReason: null })
    await expect(TaskStepService.removePlannedStep(owner, slug, first!.stepId)).rejects.toThrow('#2')
  })

  it('offers nothing to someone who does not own the task', async () => {
    const { slug } = await makeTask('PLANTEST viewer', [todo('only')])
    await TaskService.setSharing(owner, slug, { viewerFirnIds: [colleague.firnId] })

    const [step] = await TaskStepService.listSteps(colleague, slug)
    expect(step!.actions).toEqual({})
    expect((await TaskService.getDisplayTask(colleague, slug)).actions.planSteps).toBeUndefined()
  })

  it.each(['cancelTask', 'archiveTask'] as const)('refuses every step change after %s', async (close) => {
    const { slug, steps } = await makeTask(`PLANTEST ${close}`, [todo('one'), todo('two')])
    await TaskService[close](owner, slug)
    const ids = steps.map(step => step.stepId)

    const refusals = [
      () => TaskStepService.addSteps(owner, slug, [{ payload: todo('three') }]),
      () => TaskStepService.updatePlannedStep(owner, slug, ids[0]!, { payload: todo('changed') }),
      () => TaskStepService.removePlannedStep(owner, slug, ids[0]!),
      () => TaskStepService.reorderSteps(owner, slug, [...ids].reverse())
    ]
    for (const attempt of refusals) await expect(attempt()).rejects.toThrow('can no longer be changed')
    expect((await TaskStepService.listSteps(owner, slug))[0]!.actions).toEqual({})
    expect((await TaskService.getDisplayTask(owner, slug)).actions.planSteps).toBeUndefined()
  })
})

describe('Editing a step', () => {
  it('rebuilds a valid payload that only changes the texts', async () => {
    const vial = await expectVial('PLANTEST Edited Vial')
    const { slug } = await makeTask('PLANTEST edit', [
      place(vial),
      { kind: 'text', title: 'Label', contextRefs: [{ kind: 'container', slug: box.slug }] }
    ])
    const before = await TaskStepService.listSteps(owner, slug)

    for (const step of before) {
      const payload = toStepPayloadInput(step.payload, { ...stepTexts(step.payload), note: 'changed' })
      expect(stepPayloadInputSchema.safeParse(payload).success).toBe(true)
      await TaskStepService.updatePlannedStep(owner, slug, step.stepId, { payload })
    }

    const [inventory, text] = await TaskStepService.listSteps(owner, slug)
    expect(inventory!.payload).toEqual({ ...before[0]!.payload, notes: 'changed' })
    expect(text!.payload).toEqual({ ...before[1]!.payload, body: 'changed' })
  })
})

describe('Consignment steps', () => {
  it('need a recipient', () => {
    const payload = { kind: 'inventory', action: 'consign', target: { kind: 'item', slug: 'x' } }
    expect(stepPayloadInputSchema.safeParse(payload).success).toBe(false)
  })

  it('take their receipt to-do along when removed, unless something else needs it', async () => {
    const vial = await makeVial('PLANTEST Withdrawn Vial')
    const { slug, steps } = await makeTask('PLANTEST withdraw', [consign(vial), todo('afterwards')])
    const [send, receipt, afterwards] = steps
    await TaskStepService.setDependencies(owner, slug, afterwards!.stepId, [receipt!.stepId])

    const [offered] = await TaskStepService.listSteps(owner, slug)
    expect(offered!.actions?.remove?.blockedReason).toContain('#3')

    await TaskStepService.setDependencies(owner, slug, afterwards!.stepId, [])
    await TaskStepService.removePlannedStep(owner, slug, send!.stepId)
    expect((await TaskStepService.listSteps(owner, slug)).map(step => step.stepId)).toEqual([afterwards!.stepId])
  })

  it('bring a receipt to-do that is activated with them and only ticked deliberately', async () => {
    const vial = await makeVial('PLANTEST Customer Vial')
    const { slug, steps } = await makeTask('PLANTEST consign', [consign(vial)])
    const [send, receipt] = steps
    expect(receipt!.payload.kind === 'text' && receipt!.payload.title).toContain('PLANTEST Customer Vial')
    expect(receipt!.dependsOn).toEqual([send!.stepId])

    await TaskService.publishTask(owner, slug)
    const activation = await activate(slug, [send!.stepId])
    expect(activation.steps.map(step => step.stepId).sort()).toEqual(steps.map(step => step.stepId).sort())

    const everything = await recordAllDone(owner, slug, {
      activationId: activation.activationId, operationId: opId(), source: 'online'
    })
    expect(everything.results.map(result => result.stepId)).toEqual([send!.stepId])
    expect(everything.activation.state).toBe('active')
    expect((await ItemService.getItemBySlug(vial.slug))!.status).toBe('consigned')

    const ticked = await TaskExecutionService.confirmStep(owner, slug, {
      activationId: activation.activationId, stepId: receipt!.stepId, operationId: opId(), source: 'online'
    })
    expect(ticked.state).toBe('completed')
  })
})

describe('Status check at activation', () => {
  it('places an expected object through a task', async () => {
    const vial = await expectVial('PLANTEST Incoming Vial')
    const { slug, steps } = await makeTask('PLANTEST place', [place(vial)])
    await TaskService.publishTask(owner, slug)
    const activation = await activate(slug, [steps[0]!.stepId])
    await TaskExecutionService.confirmStep(owner, slug, {
      activationId: activation.activationId, stepId: steps[0]!.stepId, operationId: opId(), source: 'scanner'
    })

    const placed = (await ItemService.getItemBySlug(vial.slug))!
    expect(placed.status).toBe('available')
    expect(placed.parent?.id).toBe(box._id)
  })

  it('refuses work the inventory would reject', async () => {
    const vial = await makeVial('PLANTEST Gone Vial')
    const { slug, steps } = await makeTask('PLANTEST refused', [onItem('checkout', vial)])
    await TaskService.publishTask(owner, slug)
    await ItemService.alterItem({ itemSlug: [vial.slug], performedAction: 'post_missing' }, owner)

    await expect(activate(slug, [steps[0]!.stepId])).rejects.toThrow('would be lost')
  })

  it('follows the status through earlier steps of the same activation', async () => {
    const vial = await makeVial('PLANTEST Round Trip Vial')
    const back = { ...onItem('return', vial), expectedStatus: 'in_use' } as StepPayloadInput
    const { slug, steps } = await makeTask('PLANTEST round trip', [onItem('checkout', vial), back])
    await TaskService.publishTask(owner, slug)

    const activation = await activate(slug, steps.map(step => step.stepId))
    expect(activation.state).toBe('active')
  })
})
