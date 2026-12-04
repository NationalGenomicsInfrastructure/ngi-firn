import type { MoveTargetOption } from '~/components/select/SelectMoveTarget.vue'
import type { ContainerMoveTarget, ItemMoveTarget } from '~~/types/inventory'
import { formatTemperature } from '~/utils/inventory/temperature'

/* How a destination offered by a move-target query is listed in a SelectMoveTarget. */
export function moveTargetOption(target: ItemMoveTarget | ContainerMoveTarget): MoveTargetOption {
  const parts = [
    'classification' in target && target.classification ? `${target.name} [${target.classification}]` : target.name,
    `${target.free ?? 'Unlimited'} free`,
    'temperatureCategory' in target ? formatTemperature(target.temperatureCategory, target.temperatureCelsius) : null,
    target.kind === 'equipment' ? 'Equipment' : 'Container',
    target.planned ? 'planned' : null
  ]
  return {
    value: `${target.kind}:${target.slug}`,
    kind: target.kind,
    label: parts.filter(Boolean).join(' · ')
  }
}
