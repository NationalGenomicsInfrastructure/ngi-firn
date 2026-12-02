/*
 * What a planned destination can take. Shared by activation, which reserves the slot, and by
 * planning a new object, which refuses an unfit destination before anything is registered.
 */
import type { Container, GridPosition, StorageEquipment } from '../../../types/inventory'
import type { CapacityChildKind } from '../inventory/reservations.server'
import { isWithinGrid } from '../inventory/grid.server'
import { TaskValidationError } from './common'

/*
 * How `parent` stores an object of this kind and category: in a grid cell or as one unit of count
 * capacity. Throws when it cannot take the object, or when the requested cell does not fit.
 * `context` is appended to the message to say which step asked.
 */
export function destinationClaimKind(
  parent: Container | StorageEquipment,
  childKind: CapacityChildKind,
  category: string,
  requested: GridPosition | null | undefined,
  context = ''
): 'gridCell' | 'capacity' {
  const refuse = (reason: string): never => {
    throw new TaskValidationError(`${reason}${context}.`)
  }

  if (parent.type === 'storageEquipment') {
    if (requested) refuse(`"${parent.name}" is storage equipment without a grid, so no grid cell can be named`)
    if (childKind === 'container' && !parent.capacity?.some(entry => entry.type === category)) {
      refuse(`"${parent.name}" does not accept containers of type "${category}"`)
    }
    return 'capacity'
  }

  const entry = parent.capacity?.find(candidate => candidate.childKind === childKind && candidate.type === category)
  if (!entry) return refuse(`"${parent.name}" does not accept ${childKind}s of type "${category}"`)
  if (entry.layout !== 'grid') {
    if (requested) refuse(`"${parent.name}" stores "${category}" by count, so no grid cell can be named`)
    return 'capacity'
  }
  if (requested && !isWithinGrid(requested, { rows: entry.rows, columns: entry.columns, levels: entry.levels ?? 1 })) {
    refuse(`The requested cell lies outside the grid of "${parent.name}"`)
  }
  return 'gridCell'
}
