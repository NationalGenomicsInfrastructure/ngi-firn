/*
 * Activation planning: what activating a selection of steps would take, and everything that stands
 * in its way. Nothing here writes. Activation (activation.server.ts) evaluates, throws on the first
 * issue and otherwise acquires exactly the claims returned; the preview reports all issues. Because
 * both read one evaluation, a check added here applies to both.
 */
import { couchDB } from '../../database/couchdb'
import type { TypedDocumentReference } from '../../../types/references'
import type { Container, GridPosition, InventoryItem, StorageEquipment } from '../../../types/inventory'
import type {
  TaskActivationInclusion,
  TaskActivationIssueKind,
  TaskActivationResolution,
  TaskInventoryStepPayload,
  TaskReservationKind,
  TaskStepDocument
} from '../../../types/productivity'
import type { DestinationOverrideSchemaInput } from '../../../schemas/tasks/execution'
import {
  type InventoryStatusType,
  isActionAllowed,
  isPlacedStatus,
  statusFromAction
} from '../../../schemas/inventory/metadata'
import {
  type CapacityChildKind,
  capacityRefusal,
  findFirstFreeUnheldGridSlot,
  gridCellRefusal,
  targetHoldRefusal
} from '../inventory/reservations.server'
import { liveTargetHold, normalizeReservations } from '../inventory/reservationState'
import { isSlotOccupied } from '../inventory/grid.server'
import { type DestinationFit, destinationFit, temperatureRefusal } from './destinations.server'
import { resolveDestination } from './references.server'
import { assertCellsUnplanned } from './steps.server'
import { TaskValidationError } from './common'
import { type TaskRelocatingStepPayload, hasDestination, orderStepsByDependency } from './stepState.server'

/* A hold an activation has to acquire. A grid-cell claim names its cell once evaluated. */
export interface PlannedClaim {
  stepId: string
  /* Checklist order of the step, so that among equal claims earlier steps are served first. */
  order: number
  resource: TypedDocumentReference<Container | InventoryItem | StorageEquipment>
  claimKind: TaskReservationKind
  position: GridPosition | null
  /* Capacity claims only. */
  category: string | null
  childKind: CapacityChildKind | null
}

export interface ActivationIssue {
  stepId: string
  kind: TaskActivationIssueKind
  message: string
  resolutions: TaskActivationResolution[]
  holder: TypedDocumentReference | null
  suggestedCell: GridPosition | null
}

export interface EvaluatedStep {
  /* The stored step, as planned. */
  step: TaskStepDocument
  /* What would be frozen into the activation: overrides applied, picked cell filled in. */
  payload: TaskStepDocument['payload']
  inclusion: TaskActivationInclusion
  cellPicked: boolean
}

export interface ActivationEvaluation {
  /* The steps to activate, in checklist order. */
  steps: EvaluatedStep[]
  claims: PlannedClaim[]
  /* In the order found: selection, deleted inventory, status, destination, reservations. */
  issues: ActivationIssue[]
  /* Ids of targets and destinations that no longer exist. */
  missingResourceIds: string[]
}

type TargetDoc = Container | InventoryItem
type ParentDoc = Container | StorageEquipment

const INVENTORY_ITEM_TYPE = 'inventoryItem'

/* Claims simulated during an evaluation belong to no real activation. */
const SIMULATED_ACTIVATION = 'activation-preview'

const REFILL_HINT = ' One activation cannot free a place and fill it again: activate the removal first.'

/*
 * Evaluate activating `requestedStepIds` among `allSteps` (every step of the task, in checklist
 * order). Throws only for a malformed request; whatever stands in the way of a well-formed one is
 * returned as issues.
 */
export async function evaluateActivation(
  allSteps: TaskStepDocument[],
  requestedStepIds: string[],
  overrides: DestinationOverrideSchemaInput[] = []
): Promise<ActivationEvaluation> {
  const issues: ActivationIssue[] = []
  const report = (
    stepId: string,
    kind: TaskActivationIssueKind,
    message: string,
    resolutions: TaskActivationResolution[],
    extra: Partial<Pick<ActivationIssue, 'holder' | 'suggestedCell'>> = {}
  ) => {
    issues.push({ stepId, kind, message, resolutions: [...resolutions, 'excludeStep'], holder: null, suggestedCell: null, ...extra })
  }

  const selected = selectActivationSet(requestedStepIds, new Map(allSteps.map(s => [s.stepId, s])), report)
  const effective = await applyOverrides(selected, overrides)
  const effectiveById = new Map(effective.map(s => [s.stepId, s]))

  const targetDocs = await loadInventoryTargets(effective)
  const parentDocs = await loadDestinationParents(effective)

  const missing = new Set<string>()
  for (const step of effective) {
    const payload = step.payload
    if (payload.kind !== 'inventory') continue
    const gone: string[] = []
    if (!targetDocs.has(payload.target.ref.id)) gone.push(payload.target.ref.id)
    if (hasDestination(payload) && !parentDocs.has(payload.destination.parent.ref.id)) gone.push(payload.destination.parent.ref.id)
    if (gone.length === 0) continue
    for (const id of gone) missing.add(id)
    report(step.stepId, 'object_deleted', `Step ${step.stepId} refers to inventory that no longer exists.`, [])
  }

  const blocked = () => new Set(issues.map(issue => issue.stepId))

  checkStatuses(effective, blocked(), targetDocs, parentDocs, report)

  // Destination fit, independent of what else is reserved.
  const claims: PlannedClaim[] = []
  const plannedById = new Map(selected.map(s => [s.stepId, s]))
  for (const step of effective) {
    const payload = step.payload
    if (payload.kind !== 'inventory') continue
    const target = targetDocs.get(payload.target.ref.id)
    if (!target) continue
    claims.push({
      stepId: step.stepId,
      order: step.order,
      resource: payload.target.ref as TypedDocumentReference<TargetDoc>,
      claimKind: 'target',
      position: null,
      category: null,
      childKind: null
    })
    if (!hasDestination(payload) || blocked().has(step.stepId)) continue
    const parent = parentDocs.get(payload.destination.parent.ref.id)!
    const planned = plannedById.get(step.stepId)!.payload as TaskRelocatingStepPayload
    const overridden = overrides.some(o => o.stepId === step.stepId)
    const context = ` (step ${step.stepId})`

    if (overridden) {
      const newParent = planned.destination.parent.ref.id !== parent._id
      // A container the task has yet to store would need a dependency the plan does not have.
      if (newParent && parent.type === 'container' && !isPlacedStatus(parent.status)) {
        report(step.stepId, 'destination_unfit', `"${parent.name}" must already be stored to be chosen at activation${context}.`, ['chooseDestination'])
        continue
      }
      const conflict = plannedCellConflict(allSteps, effectiveById, step)
      if (conflict) {
        report(step.stepId, 'cell_unavailable', conflict, ['autoCell', 'chooseCell', 'chooseDestination'])
        continue
      }
    }

    const claim = destinationClaim(step, payload, target, parent, context)
    if ('refusal' in claim) {
      const ways: TaskActivationResolution[] = claim.cell === 'outside'
        ? ['autoCell', 'chooseCell']
        : claim.cell === 'unnamed' ? ['autoCell'] : []
      report(step.stepId, 'destination_unfit', claim.refusal, [...ways, 'chooseDestination'])
      continue
    }
    claims.push(claim)
  }

  // Reservations: target holds first, so that a step whose object is taken reserves no space.
  // A step that is not free to activate may well be the one holding these, so it claims nothing.
  const taken = new Set(issues.filter(issue => issue.kind === 'step_not_planned').map(issue => issue.stepId))
  const ordered = orderClaims(claims.filter(claim => !taken.has(claim.stepId)))
  for (const claim of ordered.filter(c => c.claimKind === 'target')) {
    const target = targetDocs.get(claim.resource.id)!
    const refusal = targetHoldRefusal(target, SIMULATED_ACTIVATION)
    if (refusal) report(claim.stepId, 'target_reserved', refusal, [], { holder: liveTargetHold(target)?.executor ?? null })
  }

  // Destination claims are simulated on copies of the parents, so each step sees the earlier ones.
  const simulated = new Map<string, ParentDoc>([...parentDocs].map(([id, doc]) => [id, structuredClone(doc)]))
  const cellPicked = new Set<string>()
  const askedFor = cellsAskedForOutside(selected, allSteps)
  const unfit = blocked()
  for (const claim of ordered) {
    if (claim.claimKind === 'target' || unfit.has(claim.stepId)) continue
    const parent = simulated.get(claim.resource.id)!
    const owner = { activationId: SIMULATED_ACTIVATION, stepId: claim.stepId }
    const hint = () => refillHint(effective, targetDocs, parent, claim)
    const state = normalizeReservations(parent.reservations)

    if (claim.claimKind === 'capacity') {
      const refusal = capacityRefusal(parent, claim.category!, claim.childKind!, 1, owner)
      if (refusal) {
        report(claim.stepId, 'no_capacity', `${refusal}${hint()}`, ['chooseDestination'])
        continue
      }
      state.capacityClaims.push({ ...owner, category: claim.category!, count: 1, generation: 1, state: 'held', operationId: null })
    }
    else {
      const grid = parent.type === 'container' ? parent.capacity?.find(entry => entry.layout === 'grid') : undefined
      // Picks and suggestions also stay clear of the cells the rest of the plan asks for.
      const free = async () => grid?.layout === 'grid'
        ? findFirstFreeUnheldGridSlot(withSimulatedCells(parent as Container, askedFor.get(parent._id)), grid)
        : null
      if (claim.position) {
        const refusal = gridCellRefusal(parent, claim.position, await isSlotOccupied(parent._id, claim.position), owner)
        if (refusal) {
          const suggestedCell = await free()
          report(claim.stepId, 'cell_unavailable', `${refusal}${hint()}`,
            suggestedCell ? ['autoCell', 'chooseCell', 'chooseDestination'] : ['chooseDestination'], { suggestedCell })
          continue
        }
      }
      else {
        const picked = await free()
        if (!picked) {
          report(claim.stepId, 'no_capacity', `"${parent.name}" has no free cell left to reserve.${hint()}`, ['chooseDestination'])
          continue
        }
        claim.position = picked
        cellPicked.add(claim.stepId)
      }
      state.gridCells.push({ ...owner, position: claim.position, generation: 1, state: 'held', operationId: null })
    }
    parent.reservations = state
  }

  const requested = new Set(requestedStepIds)
  const selectedIds = new Set(selected.map(s => s.stepId))
  return {
    steps: selected.map(step => ({
      step,
      payload: withReservedCell(effectiveById.get(step.stepId)!, claims),
      inclusion: requested.has(step.stepId)
        ? 'selected'
        : step.followUpOf && selectedIds.has(step.followUpOf) ? 'follow_up' : 'prerequisite',
      cellPicked: cellPicked.has(step.stepId)
    })),
    claims,
    issues,
    missingResourceIds: [...missing]
  }
}

/*
 * The other steps of the selection that fall away when `stepId` is left out of it: everything that
 * depends on it, which would pull it back in. Follow-ups depend on the step they follow.
 */
export function stepsExcludedWith(stepId: string, selection: TaskStepDocument[]): string[] {
  const excluded = new Set([stepId])
  let grew = true
  while (grew) {
    grew = false
    for (const step of selection) {
      if (excluded.has(step.stepId) || !step.dependsOn.some(id => excluded.has(id))) continue
      excluded.add(step.stepId)
      grew = true
    }
  }
  excluded.delete(stepId)
  return selection.filter(step => excluded.has(step.stepId)).map(step => step.stepId)
}

type Report = (stepId: string, kind: TaskActivationIssueKind, message: string, resolutions: TaskActivationResolution[]) => void

/*
 * Expand the requested steps to the set that must be activated: every requested step plus the
 * transitive closure of its still-unresolved prerequisites, and the planned follow-ups of these.
 * Completed prerequisites need no new hold; a prerequisite in any other non-planned state blocks
 * activation for explicit replanning.
 */
function selectActivationSet(
  requestedStepIds: string[],
  byId: Map<string, TaskStepDocument>,
  report: Report
): TaskStepDocument[] {
  if (requestedStepIds.length === 0) {
    throw new TaskValidationError('Select at least one step to activate.')
  }
  const selected = new Map<string, TaskStepDocument>()
  const visiting = new Set<string>()

  const visit = (stepId: string): void => {
    const step = byId.get(stepId)
    if (!step) throw new TaskValidationError(`Step ${stepId} does not belong to this task.`)
    if (selected.has(stepId)) return
    if (visiting.has(stepId)) return
    visiting.add(stepId)
    for (const depId of step.dependsOn) {
      const dep = byId.get(depId)
      if (!dep) throw new TaskValidationError(`Step ${stepId} depends on unknown step ${depId}.`)
      if (dep.state === 'completed') continue
      if (dep.state !== 'planned') {
        report(stepId, 'prerequisite_blocked', `Prerequisite ${depId} is ${dep.state}; resolve or replan it before activating ${stepId}.`, [])
        continue
      }
      visit(depId)
    }
    if (step.state !== 'planned') {
      report(stepId, 'step_not_planned', `Step ${stepId} is ${step.state} and cannot be activated.`, [])
    }
    visiting.delete(stepId)
    selected.set(stepId, step)
  }

  for (const id of requestedStepIds) visit(id)
  // Follow-ups come along with the step they follow, so the activation stays open until they are done.
  for (const step of byId.values()) {
    if (step.followUpOf && step.state === 'planned' && selected.has(step.followUpOf)) visit(step.stepId)
  }
  return [...selected.values()].sort((a, b) => a.order - b.order)
}

/* Fetch and validate every inventory step's target document, keyed by its document id. */
async function loadInventoryTargets(
  steps: TaskStepDocument[]
): Promise<Map<string, Container | InventoryItem>> {
  const targetIds = steps
    .filter(step => step.payload.kind === 'inventory')
    .map(step => (step.payload as TaskInventoryStepPayload).target.ref.id)
  const unique = [...new Set(targetIds)]
  const docs = await couchDB.getDocumentsByIds<Container | InventoryItem>(unique)
  const byId = new Map<string, Container | InventoryItem>()
  unique.forEach((id, index) => {
    const doc = docs[index]
    if (doc && (doc.type === 'container' || doc.type === INVENTORY_ITEM_TYPE)) {
      byId.set(id, doc)
    }
  })
  return byId
}

/* Fetch every move/locate destination parent in the activation set, keyed by its document id. */
async function loadDestinationParents(
  steps: TaskStepDocument[]
): Promise<Map<string, Container | StorageEquipment>> {
  const parentIds = steps.flatMap((step) => {
    const payload = step.payload
    return payload.kind === 'inventory' && hasDestination(payload)
      ? [payload.destination.parent.ref.id]
      : []
  })
  const unique = [...new Set(parentIds)]
  const docs = await couchDB.getDocumentsByIds<Container | StorageEquipment | { type: string }>(unique)
  const byId = new Map<string, Container | StorageEquipment>()
  unique.forEach((id, index) => {
    const doc = docs[index]
    if (!doc) return
    if (doc.type !== 'container' && doc.type !== 'storageEquipment') {
      throw new TaskValidationError('A move destination must be a storage equipment or a container.')
    }
    byId.set(id, doc as Container | StorageEquipment)
  })
  return byId
}

/* The step's payload with the grid cell reserved for its destination filled in, when one was picked. */
function withReservedCell(step: TaskStepDocument, claims: PlannedClaim[]): TaskStepDocument['payload'] {
  const payload = step.payload
  if (payload.kind !== 'inventory' || !hasDestination(payload)) return payload
  const cell = claims.find(claim => claim.stepId === step.stepId && claim.claimKind === 'gridCell')?.position
  if (!cell) return payload
  return { ...payload, destination: { ...payload.destination, position: cell } }
}

/*
 * Deterministic acquisition order: resource id, then kind, then requested grid cells before those
 * still to be picked (so no step is handed a cell another one asked for), then checklist order.
 */
export function orderClaims(claims: PlannedClaim[]): PlannedClaim[] {
  return [...claims].sort((a, b) => {
    if (a.resource.id !== b.resource.id) return a.resource.id < b.resource.id ? -1 : 1
    if (a.claimKind !== b.claimKind) return a.claimKind < b.claimKind ? -1 : 1
    if (!a.position !== !b.position) return a.position ? -1 : 1
    return a.order - b.order
  })
}

/* The selection with the overridden destinations in place of the planned ones. */
async function applyOverrides(
  selection: TaskStepDocument[],
  overrides: DestinationOverrideSchemaInput[]
): Promise<TaskStepDocument[]> {
  const replaced = new Map<string, TaskStepDocument>()
  for (const { stepId, destination } of overrides) {
    const step = selection.find(candidate => candidate.stepId === stepId)
    if (!step) throw new TaskValidationError(`Step ${stepId} is not part of this activation.`)
    const payload = step.payload
    if (payload.kind !== 'inventory' || !hasDestination(payload)) {
      throw new TaskValidationError(`Step ${stepId} has no destination to override.`)
    }
    replaced.set(stepId, { ...step, payload: { ...payload, destination: await resolveDestination(destination) } })
  }
  return selection.map(step => replaced.get(step.stepId) ?? step)
}

/* Why an overridden cell cannot be used: another open step of the task already asks for it. */
function plannedCellConflict(
  allSteps: TaskStepDocument[],
  effectiveById: Map<string, TaskStepDocument>,
  step: TaskStepDocument
): string | null {
  const others = allSteps.map(other => other.stepId === step.stepId
    ? { ...other, payload: { kind: 'text' as const, title: '', body: null, contextRefs: null } }
    : effectiveById.get(other.stepId) ?? other)
  try {
    assertCellsUnplanned(others, [step.payload])
    return null
  }
  catch (error) {
    if (error instanceof TaskValidationError) return error.message
    throw error
  }
}

/*
 * Refuse work the inventory would reject at confirmation. The steps are walked in the order they
 * would be carried out while the status of each object is tracked, so "place this box, then move
 * a tube into it" or "check out, then return" can be activated together. A step that is in the way
 * changes nothing.
 */
function checkStatuses(
  steps: TaskStepDocument[],
  blocked: Set<string>,
  targetDocs: Map<string, TargetDoc>,
  parentDocs: Map<string, ParentDoc>,
  report: Report
): void {
  const simulated = new Map<string, InventoryStatusType>()
  for (const [id, doc] of targetDocs) simulated.set(id, doc.status)
  for (const [id, doc] of parentDocs) {
    if (doc.type === 'container') simulated.set(id, doc.status)
  }

  const byId = new Map(steps.map(step => [step.stepId, step]))
  for (const stepId of orderStepsByDependency([...byId.keys()], byId)) {
    const payload = byId.get(stepId)!.payload
    if (payload.kind !== 'inventory' || blocked.has(stepId)) continue
    const targetId = payload.target.ref.id
    const status = simulated.get(targetId)
    if (!status) continue

    const { name } = targetDocs.get(targetId)!
    if (payload.expectedStatus && status !== payload.expectedStatus) {
      report(stepId, 'status_not_allowed', `Step ${stepId} expected "${name}" to be ${payload.expectedStatus}, but it would be ${status}.`, [])
      continue
    }
    if (!isActionAllowed(payload.action, status)) {
      report(stepId, 'status_not_allowed', `Step ${stepId} cannot ${payload.action} "${name}", which would be ${status} at that point.`, [])
      continue
    }
    if (hasDestination(payload)) {
      const parentStatus = simulated.get(payload.destination.parent.ref.id)
      if (parentStatus && !isPlacedStatus(parentStatus)) {
        report(stepId, 'destination_unfit', `Step ${stepId} cannot put "${name}" into "${payload.destination.parent.name}", which would be ${parentStatus} at that point.`, ['chooseDestination'])
        continue
      }
    }
    simulated.set(targetId, statusFromAction(payload.action) ?? status)
  }
}

/*
 * A move/locate destination reserves either an exact grid cell or one unit of count capacity, decided
 * by how the destination actually stores this kind of object. A destination that cannot take the
 * object at all, or is at the wrong temperature for it, is refused here rather than surfacing when
 * the step is confirmed.
 */
function destinationClaim(
  step: TaskStepDocument,
  payload: TaskRelocatingStepPayload,
  target: TargetDoc,
  parent: ParentDoc,
  context: string
): PlannedClaim | Extract<DestinationFit, { refusal: string }> {
  const { stepId, order } = step
  const resource = payload.destination.parent.ref as TypedDocumentReference<ParentDoc>
  const childKind: CapacityChildKind = payload.targetKind === 'item' ? 'item' : 'container'
  const category = target.type === INVENTORY_ITEM_TYPE ? target.category : target.containerType
  const requested = payload.destination.position
  const fit = destinationFit(parent, childKind, category, requested, context)
  if ('refusal' in fit) return fit
  const refusal = temperatureRefusal({ category: target.temperatureCategory, celsius: target.temperatureCelsius }, parent, context)
  if (refusal) return { refusal }
  return fit.claimKind === 'gridCell'
    // With no cell requested, one is picked while the claim is simulated.
    ? { stepId, order, resource, claimKind: 'gridCell', position: requested ?? null, category: null, childKind: null }
    : { stepId, order, resource, claimKind: 'capacity', position: null, category, childKind }
}

/* The grid cells that planned steps left out of the selection ask for, by destination id. */
function cellsAskedForOutside(
  selection: TaskStepDocument[],
  allSteps: TaskStepDocument[]
): Map<string, { stepId: string, position: GridPosition }[]> {
  const selected = new Set(selection.map(step => step.stepId))
  const cells = new Map<string, { stepId: string, position: GridPosition }[]>()
  for (const { stepId, state, payload } of allSteps) {
    if (selected.has(stepId) || state !== 'planned' || payload.kind !== 'inventory' || !hasDestination(payload)) continue
    const { parent, position } = payload.destination
    if (!position) continue
    cells.set(parent.ref.id, [...cells.get(parent.ref.id) ?? [], { stepId, position }])
  }
  return cells
}

/* A copy of the container on which these cells count as reserved too. */
function withSimulatedCells(parent: Container, cells: { stepId: string, position: GridPosition }[] = []): Container {
  const state = normalizeReservations(structuredClone(parent.reservations))
  for (const { stepId, position } of cells) {
    state.gridCells.push({ activationId: SIMULATED_ACTIVATION, stepId, position, generation: 1, state: 'held', operationId: null })
  }
  return { ...parent, reservations: state }
}

/* Explains a full destination when another selected step is what would make room in it. */
function refillHint(
  steps: TaskStepDocument[],
  targetDocs: Map<string, TargetDoc>,
  parent: ParentDoc,
  claim: PlannedClaim
): string {
  const makesRoom = steps.some(({ stepId, payload }) => {
    if (stepId === claim.stepId || payload.kind !== 'inventory') return false
    if (!['move', 'consign', 'dispose'].includes(payload.action)) return false
    const target = targetDocs.get(payload.target.ref.id)
    if (!target || target.parent?.id !== parent._id) return false
    const cell = claim.position
    if (!cell) return true
    const occupied = target.type === INVENTORY_ITEM_TYPE ? target.position : target.positionParent
    return !!occupied && occupied.row === cell.row && occupied.column === cell.column
      && (occupied.level ?? 1) === (cell.level ?? 1)
  })
  return makesRoom ? REFILL_HINT : ''
}
