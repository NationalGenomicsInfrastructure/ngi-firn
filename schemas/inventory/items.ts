import { z } from 'zod'
import { gridPositionSchema } from './grid'
import { inventoryActionSchema, inventoryClassificationSchema, inventoryFlagSchema } from './metadata'
import { temperatureCategorySchema } from './temperature'

// Physical item form-factor classifications.
export const itemTypeSchema = z.enum([
  'ampoule',
  'blottingMembrane',
  'bottle',
  'capillary',
  'cassette',
  'conicalTube',
  'cryovial',
  'cuvette',
  'jar',
  'kit',
  'microcentrifugeTube',
  'microscopySlide',
  'pcrStrip',
  'petriDish',
  'plate',
  'spinColumn',
  'vial',
  'other'
])

const itemParentKindSchema = z.enum(['equipment', 'container'])

export const createItemSchema = z.object({
  category: itemTypeSchema,
  classification: inventoryClassificationSchema.nullish(),
  name: z.string().min(1, { message: 'Item name is required' }),
  label: z.string().nullish(),
  description: z.string().nullish(),
  quantity: z.number().nonnegative().nullish(),
  unit: z.string().nullish(),
  concentration: z.number().nonnegative().nullish(),
  concentrationUnit: z.string().nullish(),
  temperatureCategory: temperatureCategorySchema.nullish(),
  temperatureCelsius: z.number().nullish(),
  arrivalDate: z.string().nullish(),
  openingDate: z.string().nullish(),
  expiryDate: z.string().nullish(),
  lotNumber: z.string().nullish(),
  barcode: z.string().nullish(),
  templateId: z.string().nullish(),
  notes: z.string().nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  parentSlug: z.string().min(1, { message: 'Parent identifier is required' }),
  parentKind: itemParentKindSchema,
  position: gridPositionSchema.nullish(),
  projectIds: z.array(z.string()).nullish()
})

/* An item that is expected (e.g. ordered) but not received yet: it has no parent or position. */
export const registerExpectedItemSchema = createItemSchema.omit({ parentSlug: true, parentKind: true, position: true })

/* The most items one batch can register. */
export const MAX_ITEM_BATCH_SIZE = 100

/*
 * A batch registers N items that share one definition. `position` is replaced by an optional
 * `startPosition` because one slot cannot hold N items: the server fills a run of slots beginning
 * there. Names are explicit (the client proposes them, the user edits them) and barcodes are per
 * entry; a blank barcode means the server issues one.
 */
export const batchItemEntrySchema = z.object({
  name: z.string().trim().min(1, { message: 'Item name is required' }),
  barcode: z.string().nullish()
})

const batchEntriesSchema = z.array(batchItemEntrySchema)
  .min(2, { message: 'A batch needs at least two items' })
  .max(MAX_ITEM_BATCH_SIZE, { message: `A batch can hold at most ${MAX_ITEM_BATCH_SIZE} items` })

export const createItemBatchSchema = createItemSchema
  .omit({ name: true, barcode: true, position: true })
  .extend({ startPosition: gridPositionSchema.nullish(), entries: batchEntriesSchema })

export const registerExpectedItemBatchSchema = registerExpectedItemSchema
  .omit({ name: true, barcode: true })
  .extend({ entries: batchEntriesSchema })

export const updateItemSchema = z.object({
  itemSlug: z.string().min(1, { message: 'Item identifier is required' }),
  classification: inventoryClassificationSchema.nullish(),
  name: z.string().min(1).optional(),
  label: z.string().nullish(),
  description: z.string().nullish(),
  quantity: z.number().nonnegative().nullish(),
  unit: z.string().nullish(),
  concentration: z.number().nonnegative().nullish(),
  concentrationUnit: z.string().nullish(),
  temperatureCategory: temperatureCategorySchema.nullish(),
  temperatureCelsius: z.number().nullish(),
  arrivalDate: z.string().nullish(),
  openingDate: z.string().nullish(),
  expiryDate: z.string().nullish(),
  lotNumber: z.string().nullish(),
  barcode: z.string().nullish(),
  templateId: z.string().nullish(),
  notes: z.string().nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  logComment: z.string().nullish()
})

export const deleteItemSchema = z.object({
  itemSlug: z.array(z.string().min(1, { message: 'Item identifier is required' }))
    .min(1, { message: 'At least one item identifier is required' })
})

export const moveItemSchema = z.object({
  itemSlug: z.array(z.string().min(1, { message: 'Item identifier is required' }))
    .min(1, { message: 'At least one item identifier is required' }),
  newParentSlug: z.string().min(1, { message: 'Target parent identifier is required' }),
  newParentKind: itemParentKindSchema,
  position: gridPositionSchema.nullish(),
  logComment: z.string().nullish()
}).superRefine((input, ctx) => {
  if (input.position && input.itemSlug.length > 1) {
    ctx.addIssue({
      code: 'custom',
      path: ['position'],
      message: 'An explicit position can only be supplied when moving a single item.'
    })
  }
})

export const locateItemSchema = z.object({
  itemSlug: z.array(z.string().min(1, { message: 'Item identifier is required' }))
    .min(1, { message: 'At least one item identifier is required' }),
  newParentSlug: z.string().min(1, { message: 'Target parent identifier is required' }),
  newParentKind: itemParentKindSchema,
  position: gridPositionSchema.nullish(),
  /*
   * Receiving an expected item is its arrival: `place` may stamp this date (YYYY-MM-DD) on every
   * placed item. Lost items arrived long ago, so the server refuses it for `locate`.
   */
  arrivalDate: z.iso.date().nullish(),
  logComment: z.string().nullish()
}).superRefine((input, ctx) => {
  if (input.position && input.itemSlug.length > 1) {
    ctx.addIssue({
      code: 'custom',
      path: ['position'],
      message: 'An explicit position can only be supplied when locating a single item.'
    })
  }
})

export const alterItemSchema = z.object({
  itemSlug: z.array(z.string().min(1, { message: 'Item identifier is required' }))
    .min(1, { message: 'At least one item identifier is required' }),
  performedAction: inventoryActionSchema,
  flagKind: inventoryFlagSchema.nullish(),
  logComment: z.string().nullish()
})

/* Default and limits of the "all projects closed for n days" expiry criterion. */
export const DEFAULT_CLOSED_FOR_DAYS = 365
export const MAX_CLOSED_FOR_DAYS = 3650

export const expiryCandidatesSchema = z.object({
  closedForDays: z.number().int().min(1).max(MAX_CLOSED_FOR_DAYS).default(DEFAULT_CLOSED_FOR_DAYS)
})

export const itemMoveTargetsSchema = z.object({
  itemSlug: z.string().min(1, { message: 'Item identifier is required' })
})

/* What new items need from a parent: used to suggest where they can be registered. */
export const itemPlacementTargetsSchema = z.object({
  category: itemTypeSchema,
  count: z.number().int().min(1).max(MAX_ITEM_BATCH_SIZE),
  classification: inventoryClassificationSchema.nullish(),
  temperatureCategory: temperatureCategorySchema.nullish(),
  temperatureCelsius: z.number().nullish()
})

/* Where a batch of new items would go in a parent: the slots a start position leads to. */
export const batchSlotPreviewSchema = z.object({
  parentSlug: z.string().min(1, { message: 'Parent identifier is required' }),
  category: itemTypeSchema,
  count: z.number().int().min(1).max(MAX_ITEM_BATCH_SIZE),
  startPosition: gridPositionSchema.nullish()
})

export const itemMoveTargetsBatchSchema = z.object({
  itemSlug: z.array(z.string().min(1, { message: 'Item identifier is required' }))
    .min(1, { message: 'At least one item identifier is required' })
})

export type ItemType = z.infer<typeof itemTypeSchema>
export type ItemParentKind = z.infer<typeof itemParentKindSchema>
export type CreateItemSchemaInput = z.infer<typeof createItemSchema>
export type CreateItemFormValues = Omit<
  CreateItemSchemaInput,
  'parentSlug' | 'parentKind' | 'position' | 'projectIds'
>
export type RegisterExpectedItemSchemaInput = z.infer<typeof registerExpectedItemSchema>
export type BatchItemEntry = z.infer<typeof batchItemEntrySchema>
export type CreateItemBatchSchemaInput = z.infer<typeof createItemBatchSchema>
export type RegisterExpectedItemBatchSchemaInput = z.infer<typeof registerExpectedItemBatchSchema>
export type UpdateItemSchemaInput = z.infer<typeof updateItemSchema>
export type DeleteItemSchemaInput = z.infer<typeof deleteItemSchema>
export type MoveItemSchemaInput = z.infer<typeof moveItemSchema>
export type LocateItemSchemaInput = z.infer<typeof locateItemSchema>
export type ExpiryCandidatesSchemaInput = z.input<typeof expiryCandidatesSchema>
export type AlterItemSchemaInput = z.infer<typeof alterItemSchema>
export type ItemPlacementTargetsSchemaInput = z.infer<typeof itemPlacementTargetsSchema>
export type BatchSlotPreviewSchemaInput = z.infer<typeof batchSlotPreviewSchema>
export type ItemMoveTargetsSchemaInput = z.infer<typeof itemMoveTargetsSchema>
export type ItemMoveTargetsBatchSchemaInput = z.infer<typeof itemMoveTargetsBatchSchema>
