/*
 * Objects that exist only in a task's plan: registering a new container or item together with the
 * step that will store it, and offering planned containers as destinations of further steps.
 *
 * The inventory stays unaware of tasks: it only registers an expected object or answers its own
 * move-target lookup.
 */
import { couchDB } from '../../database/couchdb'
import type { FirnUser } from '../../../types/auth'
import type { Container, ContainerMoveTarget, InventoryItem, ItemMoveTarget, StorageEquipment } from '../../../types/inventory'
import type { TaskDocument, TaskStepDocument } from '../../../types/productivity'
import type { AddNewObjectSchemaInput, PlanningMoveTargetsSchemaInput } from '../../../schemas/tasks/steps'
import type { TaskDestinationInput } from '../../../schemas/tasks/common'
import { isPlacedStatus } from '../../../schemas/inventory/metadata'
import { formatTemperature, temperaturesCompatible } from '../../../schemas/inventory/temperature'
import { assertCanPlanSteps } from '../../auth/taskPolicy'
import { ContainerService } from '../inventory/containers.server'
import { EquipmentService } from '../inventory/equipment.server'
import { ItemService } from '../inventory/items.server'
import { TaskNotFoundError, TaskValidationError } from './common'
import { destinationClaimKind } from './destinations.server'
import { runOperation } from './operations.server'
import { resolveStepPayload } from './references.server'
import { hasDestination, isOpenStepState } from './stepState.server'
import { TaskStepService, plannedPlacements } from './steps.server'
import { TaskService } from './tasks.server'

type NewObject = AddNewObjectSchemaInput['object']

/*
 * Register a new object as expected (stored nowhere) and add the step that places it. Retries with
 * the same operationId return the same step. Returns that step.
 */
export async function addNewObject(actor: FirnUser, slug: string, input: AddNewObjectSchemaInput): Promise<TaskStepDocument> {
  const task = await TaskService.requireReadableTask(actor, slug)
  assertCanPlanSteps(task, actor)
  const { operationId, object, destination } = input

  const { stepId } = await runOperation<{ stepId: string }>({
    operationId,
    kind: 'addNewObject',
    task: { db: 'firn', id: task._id, type: 'task' },
    activation: null,
    payload: { taskId: task._id, object, destination },
    execute: async () => ({ stepId: (await registerAndPlan(actor, task, object, destination, operationId)).stepId })
  })

  const step = await TaskStepService.getStepDoc(task._id, stepId)
  if (!step) throw new TaskNotFoundError('The step has been removed again.')
  return step
}

/*
 * The body of addNewObject. The document id is derived from the operationId, so a run that follows
 * an interrupted one finds what that one already wrote instead of registering a second object.
 */
async function registerAndPlan(
  actor: FirnUser,
  task: TaskDocument,
  object: NewObject,
  destination: TaskDestinationInput,
  operationId: string
): Promise<TaskStepDocument> {
  const documentId = `${object.kind}-op-${operationId}`
  const steps = await TaskService.getStepsForTask(task._id)
  const planned = steps.find(step =>
    step.payload.kind === 'inventory' && step.payload.action === 'place' && step.payload.target.ref.id === documentId)
  if (planned) return planned

  await assertDestinationFits(object, destination, steps)
  const doc = await couchDB.getDocument<Container | InventoryItem>(documentId)
    ?? await register(actor, object, documentId)
  try {
    const payload = await resolveStepPayload({
      kind: 'inventory',
      action: 'place',
      target: { kind: object.kind, slug: doc.slug },
      destination
    })
    const [step] = await TaskStepService.insertSteps(task, [{ payload }])
    return step!
  }
  catch (error) {
    // Without its step nobody would know why the object exists.
    try {
      await couchDB.deleteDocument(doc._id, doc._rev!)
    }
    catch (rollbackError) {
      console.error(`Failed to remove "${doc.slug}" after its step could not be added:`, rollbackError)
    }
    throw error
  }
}

async function register(actor: FirnUser, object: NewObject, documentId: string): Promise<Container | InventoryItem> {
  try {
    return object.kind === 'item'
      ? await ItemService.registerExpectedItem(object.definition, actor, documentId)
      : await ContainerService.registerExpectedContainer(object.definition, actor, documentId)
  }
  catch (error) {
    // The inventory refuses e.g. a taken barcode with a plain Error; that is the caller's input.
    if (error instanceof Error && error.name === 'Error') throw new TaskValidationError(error.message)
    throw error
  }
}

/*
 * Refuse a destination that could never take the new object. Capacity is not counted: planning
 * reserves nothing, so a full parent is only refused at activation.
 */
async function assertDestinationFits(
  object: NewObject,
  destination: TaskDestinationInput,
  steps: TaskStepDocument[]
): Promise<void> {
  const parent: Container | StorageEquipment | null = destination.kind === 'container'
    ? await ContainerService.getContainerBySlug(destination.slug)
    : await EquipmentService.getEquipmentBySlug(destination.slug)
  if (!parent) throw new TaskValidationError(`Destination "${destination.slug}" does not exist.`)
  if (parent.type === 'container' && !isPlacedStatus(parent.status) && !plannedPlacements(steps).has(parent._id)) {
    throw new TaskValidationError(`"${parent.name}" cannot take any content while it is "${parent.status}". Plan to place it first.`)
  }

  const { definition } = object
  const category = object.kind === 'item' ? object.definition.category : object.definition.containerType
  destinationClaimKind(parent, object.kind, category, destination.position)

  const temperature = { category: definition.temperatureCategory ?? null, celsius: definition.temperatureCelsius ?? null }
  if (!temperaturesCompatible(temperature, { category: parent.temperatureCategory, celsius: parent.temperatureCelsius })) {
    throw new TaskValidationError(
      `Temperature ${formatTemperature(temperature.category, temperature.celsius)} requires a destination with the same temperature.`
    )
  }
}

/*
 * The destinations to offer while planning a move or placement of `slugs`: what the inventory offers
 * now, followed by the containers this task is going to store, which the inventory does not list yet.
 */
export async function planningMoveTargets(
  actor: FirnUser,
  slug: string,
  input: PlanningMoveTargetsSchemaInput
): Promise<(ItemMoveTarget | ContainerMoveTarget)[]> {
  const task = await TaskService.requireReadableTask(actor, slug)
  assertCanPlanSteps(task, actor)
  const { targetKind, slugs } = input

  const stored = targetKind === 'item'
    ? await ItemService.getMoveTargetsForItems(slugs)
    : await ContainerService.getMoveTargetsForContainers(slugs)

  const targets: (Container | InventoryItem)[] = []
  for (const targetSlug of slugs) {
    const doc = targetKind === 'item'
      ? await ItemService.getItemBySlug(targetSlug)
      : await ContainerService.getContainerBySlug(targetSlug)
    if (doc) targets.push(doc)
  }

  const planned = await plannedContainerTargets(await TaskService.getStepsForTask(task._id), targetKind, targets)
  return [...stored, ...planned]
}

async function plannedContainerTargets(
  steps: TaskStepDocument[],
  targetKind: 'container' | 'item',
  targets: (Container | InventoryItem)[]
): Promise<ItemMoveTarget[]> {
  const destinations = new Map<string, string>()
  const containerIds: string[] = []
  for (const { state, payload } of steps) {
    if (!isOpenStepState(state) || payload.kind !== 'inventory' || !hasDestination(payload)) continue
    if (payload.targetKind !== 'container') continue
    destinations.set(payload.target.ref.id, payload.destination.parent.ref.id)
    if (payload.action === 'place' || payload.action === 'locate') containerIds.push(payload.target.ref.id)
  }

  const targetIds = new Set(targets.map(target => target._id))
  /* Whether the plan puts the container into one of the objects being moved, which would be a cycle. */
  const endsUpInTarget = (containerId: string): boolean => {
    const seen = new Set<string>()
    for (let id: string | undefined = containerId; id && !seen.has(id); id = destinations.get(id)) {
      if (targetIds.has(id)) return true
      seen.add(id)
    }
    return false
  }

  const needed = new Map<string, number>()
  for (const target of targets) {
    const category = target.type === 'inventoryItem' ? target.category : target.containerType
    needed.set(category, (needed.get(category) ?? 0) + 1)
  }

  const offered: ItemMoveTarget[] = []
  for (const containerId of new Set(containerIds)) {
    if (endsUpInTarget(containerId)) continue
    const container = await ContainerService.getContainer(containerId)
    // One that is stored by now is already listed by the inventory.
    if (!container || isPlacedStatus(container.status)) continue
    const fitsTemperature = targets.every(target => temperaturesCompatible(
      { category: target.temperatureCategory, celsius: target.temperatureCelsius },
      { category: container.temperatureCategory, celsius: container.temperatureCelsius }
    ))
    if (!fitsTemperature) continue

    const accepted = await ContainerService.getAcceptedChildCapacity(container.slug, 'container')
    const free = [...needed].map(([category, count]) => {
      const entry = accepted.find(candidate => candidate.childKind === targetKind && candidate.type === category)
      return entry && entry.free >= count ? entry.free : null
    })
    if (free.some(value => value === null)) continue

    offered.push({
      slug: container.slug,
      name: container.name,
      kind: 'container',
      free: Math.min(...free as number[]),
      classification: container.classification,
      temperatureCategory: container.temperatureCategory,
      temperatureCelsius: container.temperatureCelsius,
      planned: true
    })
  }
  return offered.sort((a, b) => a.name.localeCompare(b.name))
}
