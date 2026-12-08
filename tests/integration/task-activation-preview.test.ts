/*
 * Integration tests for the activation preview and the destination overrides of an activation. Each
 * refusal is checked from both sides: the preview reports it and activating the same selection
 * fails for the same reason; a selection previewed as clean activates. Runs against the isolated
 * test CouchDB.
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
import { TaskRecoveryService } from '../../server/crud/tasks/recovery.server'
import { operationDocId } from '../../server/crud/tasks/operations.server'
import type { StepPayloadInput } from '../../schemas/tasks/steps'
import type { DestinationOverrideSchemaInput } from '../../schemas/tasks/execution'
import type { Container, InventoryItem, Room, StorageEquipment } from '../../types/inventory'
import type { FirnUser } from '../../types/auth'
import type { DisplayTaskStep } from '../../types/productivity'
import { cleanupFixture, setupBaseFixture } from './fixtures'

const createdIds: string[] = []
const createdTaskIds: string[] = []
const usedOpIds: string[] = []

let owner: FirnUser
let colleague: FirnUser
let room: Room
let freezer: StorageEquipment
let source: Container

const RUN_ID = Math.random().toString(36).slice(2, 10)
let opSeq = 0
function opId(): string {
  const id = `OP-PREV-${RUN_ID}-${opSeq++}`
  usedOpIds.push(id)
  return id
}

async function makeBox(name: string, capacity: { count: number } | { rows: number, columns: number }): Promise<Container> {
  const box = await ContainerService.createContainer({
    containerType: 'Compartment', classification: 'Sample', name,
    parentSlug: freezer.slug, parentKind: 'equipment',
    capacity: ['count' in capacity
      ? { layout: 'count', childKind: 'item', type: 'cryovial', capacity: capacity.count }
      : { layout: 'grid', childKind: 'item', type: 'cryovial', rows: capacity.rows, columns: capacity.columns, levels: 1 }]
  }, owner)
  createdIds.push(box._id)
  return box
}

async function makeVial(name: string, parent: Container = source): Promise<InventoryItem> {
  const vial = await ItemService.createItem({ category: 'cryovial', name, parentSlug: parent.slug, parentKind: 'container' }, owner)
  createdIds.push(vial._id)
  return vial
}

const checkout = (item: InventoryItem): StepPayloadInput =>
  ({ kind: 'inventory', action: 'checkout', target: { kind: 'item', slug: item.slug } })

const cell = (row: number, column: number) => ({ row, column, level: 1 })

const move = (item: InventoryItem, box: Container, position: ReturnType<typeof cell> | null = null): StepPayloadInput => ({
  kind: 'inventory', action: 'move', target: { kind: 'item', slug: item.slug },
  destination: { kind: 'container', slug: box.slug, position }
})

const override = (step: DisplayTaskStep | { stepId: string }, box: Container, position: ReturnType<typeof cell> | null = null): DestinationOverrideSchemaInput =>
  ({ stepId: step.stepId, destination: { kind: 'container', slug: box.slug, position } })

async function makeTask(title: string, payloads: StepPayloadInput[]) {
  const task = await TaskService.createTask(owner, { title })
  createdIds.push(task._id)
  createdTaskIds.push(task._id)
  const steps = await TaskStepService.addSteps(owner, task.slug, payloads.map(payload => ({ payload })))
  await TaskService.finalizeTask(owner, task.slug)
  return { slug: task.slug, taskId: task._id, steps, ids: steps.map(step => step.stepId) }
}

const preview = (slug: string, stepIds: string[], overrides?: DestinationOverrideSchemaInput[], actor: FirnUser = owner) =>
  TaskActivationService.previewActivation(actor, slug, { stepIds, overrides })

const activate = (slug: string, stepIds: string[], overrides?: DestinationOverrideSchemaInput[], actor: FirnUser = owner) =>
  TaskActivationService.activateSteps(actor, slug, { stepIds, overrides, operationId: opId() })

async function plannedDestination(slug: string, index: number) {
  const payload = (await TaskStepService.listSteps(owner, slug))[index]!.payload
  return payload.kind === 'inventory' ? payload.destination : null
}

beforeAll(async () => {
  const base = await setupBaseFixture()
  owner = base.user
  room = base.room
  createdIds.push(...base.createdIds)
  const other = await UserService.createUserByAdmin({
    googleGivenName: 'Colleague', googleFamilyName: 'Previewer', googleEmail: `bctest-preview-${RUN_ID}@scilifelab.se`, isAdmin: false
  })
  colleague = other!
  createdIds.push(colleague._id)
  freezer = await EquipmentService.createEquipment({
    parentSlug: room.slug, equipmentType: 'Freezer', name: 'PREVTEST Freezer',
    capacity: [{ type: 'Compartment', capacity: 30 }],
    itemCapacity: [{ category: 'cryovial', capacity: 20 }],
    temperatureCategory: 'deep_freezer'
  })
  createdIds.push(freezer._id)
  source = await makeBox('PREVTEST Source', { count: 60 })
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

describe('a clean selection', () => {
  it('shows the cell activation will take, and writes nothing', async () => {
    const grid = await makeBox('PREVTEST Clean Grid', { rows: 2, columns: 2 })
    const vial = await makeVial('PREVTEST Clean Vial')
    const { slug, ids } = await makeTask('PREVTEST clean', [move(vial, grid)])
    const revs = async () => [
      (await couchDB.getDocument<InventoryItem>(vial._id))!._rev,
      (await couchDB.getDocument<Container>(grid._id))!._rev
    ]
    const before = await revs()

    const result = await preview(slug, ids)
    expect(result.activatable).toBe(true)
    expect(result.steps[0]).toMatchObject({ inclusion: 'selected', cellPicked: true, issues: [] })
    expect(result.steps[0]!.destination?.position).toMatchObject(cell(1, 1))
    expect(await revs()).toEqual(before)
    expect((await plannedDestination(slug, 0))?.position).toBeNull()
    expect(await TaskActivationService.listActivations(owner, slug)).toEqual([])

    const activation = await activate(slug, ids)
    const payload = activation.steps[0]!.payload
    expect(payload.kind === 'inventory' && payload.destination?.position).toMatchObject(cell(1, 1))
  })

  it('lists prerequisites and follow-ups, and what leaving a step out takes with it', async () => {
    const vial = await makeVial('PREVTEST Chain Vial')
    const { slug, steps } = await makeTask('PREVTEST chain', [
      checkout(vial),
      { kind: 'inventory', action: 'consign', target: { kind: 'item', slug: vial.slug }, notes: 'To A. Doe' }
    ])
    const [out, send, receipt] = await TaskStepService.listSteps(owner, slug)
    await TaskStepService.setDependencies(owner, slug, send!.stepId, [steps[0]!.stepId])

    const result = await preview(slug, [send!.stepId])
    expect(result.steps.map(step => step.inclusion)).toEqual(['prerequisite', 'selected', 'follow_up'])
    expect(result.steps[0]!.excludeWith).toEqual([send!.stepId, receipt!.stepId])
    expect(result.steps[1]!.excludeWith).toEqual([receipt!.stepId])
    expect(out!.stepId).toBe(result.steps[0]!.stepId)
  })
})

describe('issues', () => {
  it('reports a status the inventory would reject', async () => {
    const vial = await makeVial('PREVTEST Lost Vial')
    const { slug, ids } = await makeTask('PREVTEST lost', [checkout(vial)])
    await ItemService.alterItem({ itemSlug: [vial.slug], performedAction: 'post_missing' }, owner)

    const [step] = (await preview(slug, ids)).steps
    expect(step!.issues).toMatchObject([{ kind: 'status_not_allowed', resolutions: ['excludeStep'] }])
    expect(step!.issues[0]!.message).toContain('would be lost')
    await expect(activate(slug, ids)).rejects.toThrow('would be lost')
  })

  it('reports who holds a reserved object, and steps that are no longer free to activate', async () => {
    const vial = await makeVial('PREVTEST Held Vial')
    const first = await makeTask('PREVTEST holder', [checkout(vial)])
    await activate(first.slug, first.ids)

    const second = await makeTask('PREVTEST wanting', [checkout(vial)])
    const [step] = (await preview(second.slug, second.ids)).steps
    expect(step!.issues).toMatchObject([{ kind: 'target_reserved', heldBy: { firnId: owner.firnId } }])
    await expect(activate(second.slug, second.ids)).rejects.toThrow(/^Cannot activate: .*reserved/)

    const [again] = (await preview(first.slug, first.ids)).steps
    expect(again!.issues).toMatchObject([{ kind: 'step_not_planned' }])
    await expect(activate(first.slug, first.ids)).rejects.toThrow(/is held and cannot be activated/)

    const [follower] = await TaskStepService.addSteps(owner, first.slug, [{ payload: { kind: 'text', title: 'Label it' }, dependsOn: first.ids }])
    const blocked = await preview(first.slug, [follower!.stepId])
    expect(blocked.steps).toMatchObject([{ stepId: follower!.stepId, issues: [{ kind: 'prerequisite_blocked' }] }])
    await expect(activate(first.slug, [follower!.stepId])).rejects.toThrow(/Prerequisite .* is held/)
  })

  it('counts earlier steps of the selection against a destination', async () => {
    const small = await makeBox('PREVTEST One Slot', { count: 1 })
    const grid = await makeBox('PREVTEST One Cell', { rows: 1, columns: 1 })
    for (const box of [small, grid]) {
      const vials = [await makeVial(`PREVTEST ${box.name} A`), await makeVial(`PREVTEST ${box.name} B`)]
      const { slug, ids } = await makeTask(`PREVTEST ${box.name}`, vials.map(vial => move(vial, box)))

      const result = await preview(slug, ids)
      expect(result.activatable).toBe(false)
      expect(result.steps[0]!.issues).toEqual([])
      expect(result.steps[1]!.issues).toMatchObject([{ kind: 'no_capacity', resolutions: ['chooseDestination', 'excludeStep'] }])
      await expect(activate(slug, ids)).rejects.toThrow(/^Cannot activate: /)
      expect((await preview(slug, [ids[0]!])).activatable).toBe(true)
    }
  })

  it('explains that one activation cannot empty a cell and fill it again', async () => {
    const grid = await makeBox('PREVTEST Refill Grid', { rows: 1, columns: 2 })
    const leaving = await makeVial('PREVTEST Leaving')
    const coming = await makeVial('PREVTEST Coming')
    await ItemService.moveItem({ itemSlug: [leaving.slug], newParentSlug: grid.slug, newParentKind: 'container', position: cell(1, 1) }, owner)
    const { slug, ids } = await makeTask('PREVTEST refill', [move(leaving, source), move(coming, grid, cell(1, 1))])

    const result = await preview(slug, ids)
    expect(result.steps[1]!.issues).toMatchObject([{ kind: 'cell_unavailable', suggestedCell: cell(1, 2) }])
    expect(result.steps[1]!.issues[0]!.message).toContain('activate the removal first')
    await expect(activate(slug, ids)).rejects.toThrow(/already occupied/)
  })

  it('refuses a destination at the wrong temperature before it can fail at the bench', async () => {
    const cold = await makeBox('PREVTEST Temp Target', { count: 5 })
    const vial = await makeVial('PREVTEST Cold Vial')
    await couchDB.updateDocument(vial._id, { ...(await couchDB.getDocument<InventoryItem>(vial._id))!, temperatureCategory: 'liquid_nitrogen' }, (await couchDB.getDocument<InventoryItem>(vial._id))!._rev!)
    const { slug, ids } = await makeTask('PREVTEST temperature', [move(vial, cold)])

    const [step] = (await preview(slug, ids)).steps
    expect(step!.issues).toMatchObject([{ kind: 'destination_unfit', resolutions: ['chooseDestination', 'excludeStep'] }])
    await expect(activate(slug, ids)).rejects.toThrow(/same temperature/)
  })

  it('reports deleted inventory without cancelling anything, which activating does', async () => {
    const vial = await makeVial('PREVTEST Vanishing')
    const { slug, ids } = await makeTask('PREVTEST deleted', [checkout(vial)])
    // Removed behind the services' back, so that no delete path cancels the step first.
    await couchDB.deleteDocument(vial._id, (await couchDB.getDocument<InventoryItem>(vial._id))!._rev!)

    const [step] = (await preview(slug, ids)).steps
    expect(step!.issues).toMatchObject([{ kind: 'object_deleted' }])
    expect((await TaskStepService.listSteps(owner, slug))[0]!.state).toBe('planned')

    await expect(activate(slug, ids)).rejects.toThrow(/no longer exists and were cancelled/)
    expect((await TaskStepService.listSteps(owner, slug))[0]!.state).toBe('cancelled')
  })
})

describe('destination overrides', () => {
  it('resolves a taken cell for this activation only, also for a responsible colleague', async () => {
    const grid = await makeBox('PREVTEST Taken Grid', { rows: 1, columns: 2 })
    const sitting = await makeVial('PREVTEST Sitting')
    await ItemService.moveItem({ itemSlug: [sitting.slug], newParentSlug: grid.slug, newParentKind: 'container', position: cell(1, 1) }, owner)
    const vial = await makeVial('PREVTEST Redirected')
    const { slug, ids, taskId } = await makeTask('PREVTEST override', [move(vial, grid, cell(1, 1))])
    await TaskService.setSharing(owner, slug, { responsibleFirnIds: [colleague.firnId] })

    const [taken] = (await preview(slug, ids, undefined, colleague)).steps
    expect(taken!.issues).toMatchObject([{
      kind: 'cell_unavailable', resolutions: ['autoCell', 'chooseCell', 'chooseDestination', 'excludeStep'], suggestedCell: cell(1, 2)
    }])

    const overrides = [override({ stepId: ids[0]! }, grid)]
    const resolved = await preview(slug, ids, overrides, colleague)
    expect(resolved.activatable).toBe(true)
    expect(resolved.steps[0]!.destination?.position).toMatchObject(cell(1, 2))

    const activation = await activate(slug, ids, overrides, colleague)
    expect((await plannedDestination(slug, 0))?.position).toMatchObject(cell(1, 2))
    const stored = (await TaskService.getStepsForTask(taskId))[0]!
    expect(stored.state).toBe('held')

    await TaskRecoveryService.cancelActivation(colleague, slug, {
      activationId: activation.activationId, operationId: opId(), reason: 'Back to the plan',
      declarations: [{ stepId: ids[0]!, physicallyPerformed: false }]
    })
    expect((await plannedDestination(slug, 0))?.position).toMatchObject(cell(1, 1))
  })

  it('keeps picked and suggested cells clear of the rest of the plan', async () => {
    const grid = await makeBox('PREVTEST Planned Cells', { rows: 1, columns: 3 })
    const sitting = await makeVial('PREVTEST Planned Sitting')
    const picking = await makeVial('PREVTEST Planned Picking')
    const wanting = await makeVial('PREVTEST Planned Wanting')
    const later = await makeVial('PREVTEST Planned Later')
    const { slug, ids } = await makeTask('PREVTEST planned cells', [
      move(picking, grid), move(wanting, grid, cell(1, 1)), move(later, grid, cell(1, 2))
    ])
    expect((await preview(slug, [ids[0]!])).steps[0]!.destination?.position).toMatchObject(cell(1, 3))

    await ItemService.moveItem({ itemSlug: [sitting.slug], newParentSlug: grid.slug, newParentKind: 'container', position: cell(1, 1) }, owner)
    expect((await preview(slug, [ids[1]!])).steps[0]!.issues).toMatchObject([{ kind: 'cell_unavailable', suggestedCell: cell(1, 3) }])
    const activation = await activate(slug, [ids[1]!], [override({ stepId: ids[1]! }, grid)])
    const payload = activation.steps[0]!.payload
    expect(payload.kind === 'inventory' && payload.destination?.position).toMatchObject(cell(1, 3))
  })

  it('can name another destination, but not a cell the task already asks for', async () => {
    const planned = await makeBox('PREVTEST Planned Box', { count: 5 })
    const other = await makeBox('PREVTEST Other Grid', { rows: 1, columns: 2 })
    const first = await makeVial('PREVTEST Elsewhere A')
    const second = await makeVial('PREVTEST Elsewhere B')
    const { slug, ids } = await makeTask('PREVTEST other box', [move(first, planned), move(second, other, cell(1, 1))])

    const clash = await preview(slug, [ids[0]!], [override({ stepId: ids[0]! }, other, cell(1, 1))])
    expect(clash.steps[0]!.issues).toMatchObject([{ kind: 'cell_unavailable' }])
    expect(clash.steps[0]!.issues[0]!.message).toContain('already puts something into slot')
    await expect(activate(slug, [ids[0]!], [override({ stepId: ids[0]! }, other, cell(1, 1))])).rejects.toThrow('already puts something into slot')

    const activation = await activate(slug, [ids[0]!], [override({ stepId: ids[0]! }, other, cell(1, 2))])
    const payload = activation.steps[0]!.payload
    expect(payload.kind === 'inventory' && payload.destination?.parent.entity.slug).toBe(other.slug)
  })

  it('may pick a cell in a box the task is placing, but not switch to an unstored box', async () => {
    const stored = await makeBox('PREVTEST Stored Box', { count: 5 })
    const expected = await ContainerService.registerExpectedContainer({
      containerType: 'Compartment', classification: 'Sample', name: 'PREVTEST Expected Box',
      capacity: [{ layout: 'grid', childKind: 'item', type: 'cryovial', rows: 1, columns: 2, levels: 1 }]
    }, owner)
    createdIds.push(expected._id)
    const vial = await makeVial('PREVTEST Into Expected')
    const other = await makeVial('PREVTEST Into Stored')
    const { slug, ids } = await makeTask('PREVTEST unstored', [
      { kind: 'inventory', action: 'place', target: { kind: 'container', slug: expected.slug }, destination: { kind: 'equipment', slug: freezer.slug, position: null } },
      move(vial, expected),
      move(other, stored)
    ])

    const picked = await preview(slug, ids, [override({ stepId: ids[1]! }, expected, cell(1, 2))])
    expect(picked.activatable).toBe(true)
    const switched = await preview(slug, ids, [override({ stepId: ids[2]! }, expected)])
    expect(switched.steps[2]!.issues).toMatchObject([{ kind: 'destination_unfit' }])
    expect(switched.steps[2]!.issues[0]!.message).toContain('must already be stored')
  })

  it('rejects overrides that make no sense, and an operation id reused with other overrides', async () => {
    const box = await makeBox('PREVTEST Fingerprint Box', { count: 5 })
    const vial = await makeVial('PREVTEST Fingerprint')
    const { slug, ids } = await makeTask('PREVTEST malformed', [checkout(vial), move(await makeVial('PREVTEST Fingerprint Two'), source)])

    await expect(preview(slug, [ids[0]!], [override({ stepId: ids[0]! }, box)])).rejects.toThrow('has no destination to override')
    await expect(preview(slug, [ids[0]!], [override({ stepId: ids[1]! }, box)])).rejects.toThrow('is not part of this activation')

    const operationId = opId()
    await TaskActivationService.activateSteps(owner, slug, { stepIds: [ids[1]!], operationId })
    await expect(TaskActivationService.activateSteps(owner, slug, {
      stepIds: [ids[1]!], operationId, overrides: [override({ stepId: ids[1]! }, box)]
    })).rejects.toThrow('already used for a different request')
  })

  it('is only previewed by those who may activate', async () => {
    const { slug, ids } = await makeTask('PREVTEST access', [{ kind: 'text', title: 'Look' }])
    await TaskService.setSharing(owner, slug, { viewerFirnIds: [colleague.firnId] })
    await expect(preview(slug, ids, undefined, colleague)).rejects.toThrow(/owner or a responsible/)
  })
})
