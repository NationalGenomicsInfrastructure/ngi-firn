import { useQuery } from '@pinia/colada'
import type { ContainerMoveTarget, ItemMoveTarget } from '~~/types/inventory'
import type { TaskTargetKind } from '~~/schemas/tasks/common'
import { itemMoveTargetsBatchQuery } from '~/utils/queries/inventory/items'
import { planningMoveTargetsQuery } from '~/utils/queries/tasks/steps'
import { containerMoveTargetsBatchQuery } from '~/utils/queries/inventory/containers'
import { usePlanningSession } from '~/composables/usePlanningSession'

/*
 * The destinations the move, locate and place dialogs offer. While planning they come from the
 * task, which adds the containers it is going to store itself.
 */
function useTargets<T extends ItemMoveTarget | ContainerMoveTarget>(
  kind: TaskTargetKind,
  slugs: () => string[],
  enabled: () => boolean,
  live: () => ReturnType<typeof itemMoveTargetsBatchQuery> | ReturnType<typeof containerMoveTargetsBatchQuery>
) {
  const { isPlanning, taskSlug } = usePlanningSession()
  return useQuery(() => {
    const options = isPlanning.value
      ? planningMoveTargetsQuery({ taskSlug: taskSlug.value, targetKind: kind, slugs: slugs() })
      : live()
    return { key: options.key, query: options.query as () => Promise<T[]>, enabled: enabled() }
  })
}

export function useItemMoveTargets(slugs: () => string[], enabled: () => boolean = () => true) {
  return useTargets<ItemMoveTarget>('item', slugs, enabled, () => itemMoveTargetsBatchQuery({ itemSlug: slugs() }))
}

export function useContainerMoveTargets(slugs: () => string[], enabled: () => boolean = () => true) {
  return useTargets<ContainerMoveTarget>('container', slugs, enabled, () => containerMoveTargetsBatchQuery(slugs()))
}
