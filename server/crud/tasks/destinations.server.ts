/*
 * What a planned destination can take. Shared by activation, which reserves the slot, and by
 * planning a new object, which refuses an unfit destination before anything is registered.
 */
import type { Container, GridPosition, StorageEquipment } from '../../../types/inventory'
import type { CapacityChildKind } from '../inventory/reservations.server'
import { isWithinGrid } from '../inventory/grid.server'
import { type TemperatureCategory, formatTemperature, temperaturesCompatible } from '~~/schemas/inventory/temperature'
import { TaskValidationError } from './common'

/* `cell` marks a refusal that concerns only the requested cell, not the destination itself. */
export type DestinationFit = { claimKind: 'gridCell' | 'capacity' } | { refusal: string, cell?: 'outside' | 'unnamed' }

/*
 * How `parent` stores an object of this kind and category: in a grid cell or as one unit of count
 * capacity. Refused when it cannot take the object, or when the requested cell does not fit.
 * `context` is appended to the message to say which step asked.
 */
export function destinationFit(
  parent: Container | StorageEquipment,
  childKind: CapacityChildKind,
  category: string,
  requested: GridPosition | null | undefined,
  context = ''
): DestinationFit {
  const refuse = (reason: string, cell?: 'outside' | 'unnamed'): DestinationFit => ({ refusal: `${reason}${context}.`, cell })

  if (parent.type === 'storageEquipment') {
    if (requested) return refuse(`"${parent.name}" is storage equipment without a grid, so no grid cell can be named`, 'unnamed')
    if (childKind === 'container' && !parent.capacity?.some(entry => entry.type === category)) {
      return refuse(`"${parent.name}" does not accept containers of type "${category}"`)
    }
    return { claimKind: 'capacity' }
  }

  const entry = parent.capacity?.find(candidate => candidate.childKind === childKind && candidate.type === category)
  if (!entry) return refuse(`"${parent.name}" does not accept ${childKind}s of type "${category}"`)
  if (entry.layout !== 'grid') {
    if (requested) return refuse(`"${parent.name}" stores "${category}" by count, so no grid cell can be named`, 'unnamed')
    return { claimKind: 'capacity' }
  }
  if (requested && !isWithinGrid(requested, { rows: entry.rows, columns: entry.columns, levels: entry.levels ?? 1 })) {
    return refuse(`The requested cell lies outside the grid of "${parent.name}"`, 'outside')
  }
  return { claimKind: 'gridCell' }
}

/* destinationFit for callers that refuse outright. */
export function destinationClaimKind(...args: Parameters<typeof destinationFit>): 'gridCell' | 'capacity' {
  const fit = destinationFit(...args)
  if ('refusal' in fit) throw new TaskValidationError(fit.refusal)
  return fit.claimKind
}

/* Why `parent` is at the wrong temperature for the object, or null. */
export function temperatureRefusal(
  object: { category: TemperatureCategory | null, celsius: number | null },
  parent: Container | StorageEquipment,
  context = ''
): string | null {
  const compatible = temperaturesCompatible(object, { category: parent.temperatureCategory, celsius: parent.temperatureCelsius })
  return compatible
    ? null
    : `Temperature ${formatTemperature(object.category, object.celsius)} requires a destination with the same temperature${context}.`
}
