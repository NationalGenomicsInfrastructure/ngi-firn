import { useQuery as useQueryColada } from '@pinia/colada'
import type { DisplayInventoryItem } from '~~/types/inventory'
import type { TaskInventoryAction } from '~~/schemas/tasks/enums'
import { itemsWithOpenStepsQuery } from '~/utils/queries/tasks/tasks'

/*
 * Optional filter for the incoming/expired/lost item pages: hides items that any task already has an open
 * step for (one of `actions`), so the remaining ones still need somebody's responsibility.
 */
export function useUnassignedItemFilter(items: Ref<DisplayInventoryItem[]>, actions: TaskInventoryAction[]) {
  const hideAssigned = ref(false)
  const { state, asyncStatus } = useQueryColada(() => itemsWithOpenStepsQuery(actions))

  const assignedSlugs = computed(() => new Set(state.value.status === 'success' ? state.value.data : []))
  const isReady = computed(() => state.value.status === 'success')
  const isLoading = computed(() => asyncStatus.value === 'loading')

  const visibleItems = computed(() =>
    hideAssigned.value && isReady.value ? items.value.filter(item => !assignedSlugs.value.has(item.slug)) : items.value
  )
  const hiddenCount = computed(() => items.value.length - visibleItems.value.length)

  const hidableCount = computed(() => items.value.filter(item => assignedSlugs.value.has(item.slug)).length)

  return { hideAssigned, visibleItems, hiddenCount, hidableCount, isReady, isLoading }
}
