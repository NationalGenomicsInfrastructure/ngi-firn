import { defineQueryOptions } from '@pinia/colada'
import type {
  AcceptedChildCapacity,
  DisplayInventoryActionLogEntry,
  DisplayInventoryItem,
  ExpiryCandidates,
  InventoryProjectRef,
  ItemMoveTarget
} from '~~/types/inventory'
import type { BatchSlotPreviewSchemaInput, ItemParentKind, ItemPlacementTargetsSchemaInput } from '~~/schemas/inventory/items'

export const INVENTORY_ITEMS_QUERY_KEYS = {
  root: ['inventory', 'items'] as const,
  all: () => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'all'] as const,
  byEquipment: (equipmentSlug: string) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'by-equipment', equipmentSlug] as const,
  byParent: (parentSlug: string) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'by-parent', parentSlug] as const,
  detailBySlug: (slug: string) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'detail', 'slug', slug] as const,
  actionLog: (slug: string) => [...INVENTORY_ITEMS_QUERY_KEYS.detailBySlug(slug), 'action-log'] as const,
  projectRefs: (slug: string) => [...INVENTORY_ITEMS_QUERY_KEYS.detailBySlug(slug), 'project-refs'] as const,
  acceptedCapacity: (parentKind: ItemParentKind, parentSlug: string) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'accepted-capacity', parentKind, parentSlug] as const,
  moveTargets: (itemSlug: string) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'move-targets', itemSlug] as const,
  placementTargets: (args: ItemPlacementTargetsSchemaInput) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'placement-targets', args.category, args.count, args.classification ?? null, args.temperatureCategory ?? null, args.temperatureCelsius ?? null] as const,
  batchSlotPreview: (args: BatchSlotPreviewSchemaInput) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'batch-slot-preview', args.parentSlug, args.category, args.count, args.startPosition?.level ?? 1, args.startPosition?.row ?? null, args.startPosition?.column ?? null] as const,
  expiryCandidates: (closedForDays: number) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'expiry-candidates', closedForDays] as const,
  moveTargetsBatch: (itemSlugs: string[]) => [...INVENTORY_ITEMS_QUERY_KEYS.root, 'move-targets-batch', ...[...itemSlugs].sort()] as const
} as const

export const allItemsQuery = defineQueryOptions<DisplayInventoryItem[]>({
  key: INVENTORY_ITEMS_QUERY_KEYS.all(),
  query: () => {
    const { $trpc } = useNuxtApp()
    return $trpc.inventory.items.getAllItems.query()
  }
})

export const itemBySlugQuery = defineQueryOptions(
  (slug: string) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.detailBySlug(slug),
    query: () => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getItemBySlug.query({ slug })
    }
  })
)

export const itemsByEquipmentQuery = defineQueryOptions(
  (equipmentSlug: string) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.byEquipment(equipmentSlug),
    query: (): Promise<DisplayInventoryItem[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getItemsByEquipment.query({ equipmentSlug })
    }
  })
)

export const itemsByParentQuery = defineQueryOptions(
  (parentSlug: string) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.byParent(parentSlug),
    query: (): Promise<DisplayInventoryItem[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getItemsByParent.query({ parentSlug })
    }
  })
)

export const acceptedItemCapacityQuery = defineQueryOptions(
  (args: { parentSlug: string, parentKind: ItemParentKind }) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.acceptedCapacity(args.parentKind, args.parentSlug),
    query: (): Promise<AcceptedChildCapacity[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getAcceptedItemCapacity.query(args)
    }
  })
)

export const itemMoveTargetsQuery = defineQueryOptions(
  (itemSlug: string) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.moveTargets(itemSlug),
    query: (): Promise<ItemMoveTarget[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getMoveTargets.query({ itemSlug })
    }
  })
)

export const itemMoveTargetsBatchQuery = defineQueryOptions(
  (args: { itemSlug: string[] }) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.moveTargetsBatch(args.itemSlug),
    query: (): Promise<ItemMoveTarget[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getMoveTargetsForItems.query(args)
    }
  })
)

/* The parents that can take new items of a type, count and temperature (classification only ranks). */
export const itemPlacementTargetsQuery = defineQueryOptions(
  (args: ItemPlacementTargetsSchemaInput) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.placementTargets(args),
    query: (): Promise<ItemMoveTarget[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getItemPlacementTargets.query(args)
    }
  })
)

/* The slots a batch would take in a grid parent; `hasRoom` is false when it does not fit. */
export const batchSlotPreviewQuery = defineQueryOptions(
  (args: BatchSlotPreviewSchemaInput) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.batchSlotPreview(args),
    query: () => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getBatchSlotPreview.query(args)
    }
  })
)

export const itemActionLogQuery = defineQueryOptions(
  (slug: string) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.actionLog(slug),
    query: (): Promise<DisplayInventoryActionLogEntry[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getItemActionLog.query({ slug })
    }
  })
)

export const itemProjectRefsQuery = defineQueryOptions(
  (slug: string) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.projectRefs(slug),
    query: (): Promise<InventoryProjectRef[]> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getItemProjectRefs.query({ slug })
    }
  })
)

/* Items that could be marked expired; the server decides which (past expiry date, or all projects closed for n days). */
export const expiryCandidatesQuery = defineQueryOptions(
  (closedForDays: number) => ({
    key: INVENTORY_ITEMS_QUERY_KEYS.expiryCandidates(closedForDays),
    query: (): Promise<ExpiryCandidates> => {
      const { $trpc } = useNuxtApp()
      return $trpc.inventory.items.getExpiryCandidates.query({ closedForDays })
    }
  })
)
