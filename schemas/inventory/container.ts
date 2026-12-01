import { z } from 'zod'
import { gridPositionSchema } from './grid'
import { itemTypeSchema } from './items'
import { inventoryActionSchema, inventoryFlagSchema } from './metadata'
import { temperatureCategorySchema } from './temperature'
import type { DisplayContainer } from '~~/types/inventory'

// ---------------------------------------------------------------------------
// Container type & classification vocabularies
// ---------------------------------------------------------------------------

// Container type classifications (physical form factor of the container).
export const containerTypeSchema = z.enum([
  'Bag',
  'Bin',
  'Block',
  'Box',
  'Cane',
  'Compartment',
  'Crate',
  'Drawer',
  'Goblet',
  'Rack',
  'Shelf',
  'Tray',
  'Other'
])

export type ContainerType = z.infer<typeof containerTypeSchema>

// Purpose/domain classification — mirrors the InventoryClassification union in
// types/inventory.ts. Kept as a zod enum so container CRUD input can validate it.
export const containerClassificationSchema = z.enum([
  'Sample',
  'Reagent',
  'Control',
  'Library',
  'Consumable',
  'Equipment',
  'Other'
])

export type ContainerClassification = z.infer<typeof containerClassificationSchema>

// A child stored inside a container is itself either a container or an item, so a
// capacity entry's `type` ranges over both vocabularies.
const childCategorySchema = z.union([containerTypeSchema, itemTypeSchema])

// shortcuts for the parent/child type enums used in container CRUD input validation
const parentKindSchema = z.enum(['equipment', 'container'])
const childKindSchema = z.enum(['item', 'container'])

export type ContainerParentKindType = z.infer<typeof parentKindSchema>
export type ContainerChildKindType = z.infer<typeof childKindSchema>

// ---------------------------------------------------------------------------
// Grid position — zod counterpart of the GridPosition interface (types/inventory.ts)
// ---------------------------------------------------------------------------

// Slot position of a child within its parent's grid layout. `label` is a
// human-readable slot name (e.g. "A3"); the server derives it from row/column
// via deriveGridLabel() when the client omits it.
export type GridPositionInput = z.infer<typeof gridPositionSchema>

// ---------------------------------------------------------------------------
// Capacity model
// ---------------------------------------------------------------------------
// A container declares capacity as an array of entries. Each entry is discriminated
// on `layout`:
//   - 'count' — a numeric cap for one child category (a bin that holds up to N of a
//     type). A container may have several 'count' entries (a mixed assortment).
//   - 'grid'  — a positional layout (rows × columns × levels) for exactly ONE child
//     category (a 3×3 rack of boxes). A grid container has exactly one entry.
// The two layouts never mix on one container (enforced by containerCapacityArraySchema).
//
// `childKind` is stored explicitly rather than derived from `type` because the
// CouchDB view map functions are plain JS with no imports and cannot classify a
// `type` against the enums — and container 'Other' vs item 'other' differ only by case.

const countCapacitySchema = z.object({
  layout: z.literal('count'),
  childKind: childKindSchema,
  type: childCategorySchema,
  capacity: z.number().int().min(0)
})

const gridCapacitySchema = z.object({
  layout: z.literal('grid'),
  childKind: childKindSchema,
  type: childCategorySchema,
  rows: z.number().int().min(1),
  columns: z.number().int().min(1),
  levels: z.number().int().min(1).default(1)
})

// Wire/form shape: how the client declares capacity. No server-owned occupancy.
export const containerCapacitySchema = z.discriminatedUnion('layout', [
  countCapacitySchema,
  gridCapacitySchema
])

export type ContainerCapacity = z.infer<typeof containerCapacitySchema>

// Stored/document shape: the wire shape plus the server-owned `stored` occupancy.
// `stored` is deliberately REQUIRED so that raw client input is NOT structurally
// assignable to the stored shape — the compiler rejects storing it unconverted.
// `stored` is never accepted from the client; only the CRUD service writes it.
//   - For 'count': `stored` = number of children of that category.
//   - For 'grid':  `stored` = number of occupied slots (0 ≤ stored ≤ rows*columns*levels).
export const containerCapacityEntrySchema = z.discriminatedUnion('layout', [
  countCapacitySchema.extend({ stored: z.number().int().min(0) }),
  gridCapacitySchema.extend({ stored: z.number().int().min(0) })
])

export type ContainerCapacityEntry = z.infer<typeof containerCapacityEntrySchema>

// Container-level guard for the whole capacity array:
//   - grid and count layouts must not mix; a grid container has exactly one entry (XOR).
//   - 'count' entries must not repeat a category.
export const containerCapacityArraySchema = z
  .array(containerCapacitySchema)
  .superRefine((entries, ctx) => {
    const hasGrid = entries.some(entry => entry.layout === 'grid')

    if (hasGrid && entries.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'A grid container must declare exactly one capacity entry and cannot mix grid and count layouts.'
      })
    }

    const seenCountTypes = new Set<string>()
    for (const entry of entries) {
      if (entry.layout === 'count') {
        if (seenCountTypes.has(entry.type)) {
          ctx.addIssue({
            code: 'custom',
            message: `Duplicate capacity entry for category "${entry.type}".`
          })
        }
        seenCountTypes.add(entry.type)
      }
    }
  })

// ---------------------------------------------------------------------------
// Container CRUD input schemas
// ---------------------------------------------------------------------------
// Containers are addressed by slug on the wire, exactly like rooms and equipment:
// slugs are human-readable, unique (name + random suffix) and non-sensitive, so the
// internal CouchDB _id/_rev never leave the server. The server resolves a slug to its
// document (via the by_slug view) and stores the resulting _id in a
// TypedDocumentReference. A container's parent may be storage equipment OR another
// container, so the server resolves `parentSlug` against both types.

export const createContainerSchema = z.object({
  containerType: containerTypeSchema,
  classification: containerClassificationSchema,
  name: z.string().min(1, { message: 'Container name is required' }),
  label: z.string().nullish(),
  /* Optional external label; omit to have Firn issue a unique barcode on create. */
  barcode: z.string().nullish(),
  description: z.string().nullish(),
  temperatureCategory: temperatureCategorySchema.nullish(),
  temperatureCelsius: z.number().nullish(),
  parentSlug: z.string().min(1, { message: 'Parent identifier is required' }),
  parentKind: parentKindSchema,
  // Placement of THIS container within its parent's grid (if the parent is a grid).
  position: gridPositionSchema.nullish(),
  // Wire shape — no server-owned `stored`. Acceptance is derived from the entries' `type`s.
  capacity: containerCapacityArraySchema.nullish(),
  // Optional template ID (if the container was created from a template).
  templateId: z.string().nullish(),
  // LIMS project IDs (e.g. "A.Doe_23_01") to associate at creation time.
  // The server resolves each to a DocumentReference; CouchDB _ids never cross the wire.
  projectIds: z.array(z.string()).nullish()
})

/* A container that is expected (e.g. ordered) but not received yet: it has no parent or position. */
export const registerExpectedContainerSchema = createContainerSchema.omit({ parentSlug: true, parentKind: true, position: true })

// update container metadata that is not captured by dedicated endpoints (e.g. move, alter status, etc.)
export const updateContainerSchema = z.object({
  containerSlug: z.string().min(1, { message: 'Container identifier is required' }),
  containerType: containerTypeSchema.optional(),
  classification: containerClassificationSchema.optional(),
  name: z.string().min(1).optional(),
  label: z.string().nullish(),
  barcode: z.string().nullish(),
  description: z.string().nullish(),
  temperatureCategory: temperatureCategorySchema.nullish(),
  temperatureCelsius: z.number().nullish(),
  position: gridPositionSchema.nullish(),
  capacity: containerCapacityArraySchema.nullish(),
  logComment: z.string().nullish() // Optional note to append to the container's action log
})

export const deleteContainerSchema = z.object({
  // Batch operation: one or more containers can be deleted at once, so this is an array of slugs.
  containerSlug: z
    .array(z.string().min(1, { message: 'Container identifier is required' }))
    .min(1, { message: 'At least one container identifier is required' })
})

export const moveContainerSchema = z
  .object({
    // Batch operation: one or more containers can be moved to a single shared destination at once.
    containerSlug: z
      .array(z.string().min(1, { message: 'Container identifier is required' }))
      .min(1, { message: 'At least one container identifier is required' }),
    newParentSlug: z.string().min(1, { message: 'Target parent identifier is required' }),
    newParentKind: parentKindSchema,
    // New placement within the target parent's grid (if it is a grid). An explicit position is only
    // meaningful for a single container; batches (>1) are auto-placed into the first free slots.
    position: gridPositionSchema.nullish(),
    logComment: z.string().nullish() // Optional note to append to the container's action log
  })
  .superRefine((input, ctx) => {
    if (input.position && input.containerSlug.length > 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['position'],
        message: 'An explicit position can only be supplied when moving a single container.'
      })
    }
  })

export const alterContainerSchema = z.object({
  // Batch operation: multiple containers can be updated at once, so this is an array of slugs.
  containerSlug: z.array(z.string().min(1, { message: 'Container identifier is required' })),
  performedAction: inventoryActionSchema,
  flagKind: inventoryFlagSchema.nullish(), // Optional flag category (if performedAction = 'flag')
  logComment: z.string().nullish() // Optional note to append to the container's action log
})

// Store one or more unplaced containers in a single shared parent: locate (lost -> available) or
// place (awaiting_placement -> available). The destination is either given explicitly (newParentSlug + kind,
// with an optional grid position for a single container) or, when omitted, auto-selected
// server-side as the first parent with enough free capacity for the whole batch.
export const locateContainerSchema = z
  .object({
    containerSlug: z
      .array(z.string().min(1, { message: 'Container identifier is required' }))
      .min(1, { message: 'At least one container identifier is required' }),
    // Optional explicit destination. Both must be provided together; omit both to auto-select.
    newParentSlug: z.string().min(1).nullish(),
    newParentKind: parentKindSchema.nullish(),
    // New placement within the target parent's grid — only meaningful for a single container.
    position: gridPositionSchema.nullish(),
    logComment: z.string().nullish() // Optional note to append to the container's action log
  })
  .superRefine((input, ctx) => {
    if (input.position && input.containerSlug.length > 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['position'],
        message: 'An explicit position can only be supplied when locating a single container.'
      })
    }
    if ((input.newParentSlug && !input.newParentKind) || (!input.newParentSlug && input.newParentKind)) {
      ctx.addIssue({
        code: 'custom',
        path: ['newParentKind'],
        message: 'Provide both the destination parent identifier and its kind, or neither to auto-select a location.'
      })
    }
    if (input.position && !input.newParentSlug) {
      ctx.addIssue({
        code: 'custom',
        path: ['position'],
        message: 'A position can only be supplied together with an explicit destination parent.'
      })
    }
  })

// Find candidate storage locations that can accept `count` children of `category`.
export const suggestLocationsSchema = z.object({
  category: z.string().min(1, { message: 'Item/container category is required' }),
  childType: childKindSchema,
  count: z.number().int().positive({ message: 'Requested slot count must be positive' }),
  classification: z.string().nullish(),
  ancestorId: z.string().nullish(),
  temperatureCategory: temperatureCategorySchema.nullish(),
  temperatureCelsius: z.number().nullish()
})

// Input for querying which child categories a specific parent accepts and how many
// free slots remain for each. Resolves the parent doc's own capacity array — no view.
export const acceptedChildrenSchema = z.object({
  parentSlug: z.string().min(1, { message: 'Parent identifier is required' }),
  parentKind: parentKindSchema
})

// Input for querying which parents (equipment or container) can accept a given container:
// they must accept its type and still have a free slot. The container itself, its
// descendants and its current parent are excluded server-side.
export const containerMoveTargetsSchema = z.object({
  containerSlug: z.string().min(1, { message: 'Container identifier is required' })
})

// Batch variant: candidate parents that can accept EVERY selected container at once — they
// must accept all present types with enough aggregate free capacity, excluding any selected
// container, its descendants and its current parent(s). Powers the batch-move dialog.
export const containerMoveTargetsBatchSchema = z.object({
  containerSlug: z
    .array(z.string().min(1, { message: 'Container identifier is required' }))
    .min(1, { message: 'At least one container identifier is required' })
})

// Inferred types
export type CreateContainerSchemaInput = z.infer<typeof createContainerSchema>
export type RegisterExpectedContainerSchemaInput = z.infer<typeof registerExpectedContainerSchema>
export type CreateContainerFormValues = Omit<
  CreateContainerSchemaInput,
  'parentSlug' | 'parentKind' | 'position' | 'templateId' | 'projectIds'
>
export type UpdateContainerSchemaInput = z.infer<typeof updateContainerSchema>
export type DeleteContainerSchemaInput = z.infer<typeof deleteContainerSchema> & {
  // UI-only labels for toasts; never sent to the API.
  containerNames?: string[]
  // Per-container parent context, used to locate the relevant list caches for optimistic removal.
  parents?: { slug: string, kind: 'equipment' | 'container' }[]
}
export type MoveContainerSchemaInput = z.infer<typeof moveContainerSchema> & {
  containerNames?: string[]
}
export type LocateContainerSchemaInput = z.infer<typeof locateContainerSchema> & {
  // UI-only labels for toasts; never sent to the API.
  containerNames?: string[]
}
export type AlterContainerSchemaInput = z.infer<typeof alterContainerSchema> & {
  // UI-only fallback context from the table selection; never sent to the API.
  containers?: DisplayContainer[]
}
export type SuggestLocationsSchemaInput = z.infer<typeof suggestLocationsSchema>
export type AcceptedChildrenSchemaInput = z.infer<typeof acceptedChildrenSchema>
export type ContainerMoveTargetsSchemaInput = z.infer<typeof containerMoveTargetsSchema>
export type ContainerMoveTargetsBatchSchemaInput = z.infer<typeof containerMoveTargetsBatchSchema>
