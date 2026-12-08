<script setup lang="ts">
import type { DisplayInventoryItem, GridPosition } from '~~/types/inventory'
import { useQuery as useQueryColada } from '@pinia/colada'
import { toTypedSchema } from '@vee-validate/zod'
import { z } from 'zod'
import {
  createItemSchema,
  type CreateItemFormValues,
  type ItemParentKind,
  type ItemType
} from '~~/schemas/inventory/items'
import {
  createItem,
  createItemBatch,
  registerExpectedItem,
  registerExpectedItemBatch
} from '~/utils/mutations/inventory/items'
import {
  BATCH_NUMBERING_OPTIONS,
  generateBatchNames,
  resolveBatchNumberingFromSelect,
  type BatchNumbering
} from '~/utils/inventory/batchNames'
import { acceptedItemCapacityQuery } from '~/utils/queries/inventory/items'
import { EQUIPMENT_FORM_LABEL_STYLE, type SelectOption } from '~/utils/inventory/equipment'
import { ITEM_TYPE_LABELS, ITEM_TYPE_OPTIONS, resolveItemTypeFromSelect } from '~/utils/inventory/item'
import {
  TEMPERATURE_CATEGORY_OPTIONS,
  formatTemperature,
  resolveTemperatureCategoryFromSelect
} from '~/utils/inventory/temperature'
import type { TemperatureCategory } from '~~/schemas/inventory/temperature'
import { normalizeBarcode } from '~~/schemas/inventory/barcode'
import {
  BARCODE_MODE_OPTIONS,
  resolveBarcodeModeFromSelect,
  type BarcodeMode
} from '~/utils/inventory/barcode'
import { focusFirstFormFieldError } from '~/utils/inventory/room'

const props = defineProps<{
  parentSlug: string
  parentKind: ItemParentKind
  initialValues?: Partial<CreateItemFormValues>
  submitLabel?: string
}>()

const emit = defineEmits<{
  created: []
}>()

const STEP1_FIELDS = ['category', 'name'] as const
type StepField = typeof STEP1_FIELDS[number]

const CLASSIFICATION_OPTIONS: SelectOption<string>[] = [
  { value: 'Sample', label: 'Sample' },
  { value: 'Reagent', label: 'Reagent' },
  { value: 'Control', label: 'Control' },
  { value: 'Library', label: 'Library' },
  { value: 'Consumable', label: 'Consumable' },
  { value: 'Equipment', label: 'Equipment' },
  { value: 'Other', label: 'Other' }
]

const items = computed(() => {
  const steps = [
    { title: 'Basics', description: 'Set item type and labels', icon: 'i-lucide-info', stage: 1 },
    { title: 'Details', description: 'Add optional stock details', icon: 'i-lucide-flask-conical', stage: 2 }
  ]
  // A batch records its barcodes per item, in the names step, instead of scanning one label.
  if (isBatch.value) {
    steps.push({ title: 'Names', description: 'Name and label each item', icon: 'i-lucide-list-ordered', stage: 6 })
  }
  // The scan step only exists when the user opts to record an existing label.
  else if (barcodeMode.value === 'existing') {
    steps.push({ title: 'Barcode', description: 'Scan the existing label', icon: 'i-lucide-scan-barcode', stage: 4 })
  }
  steps.push({ title: 'Placement', description: 'Choose where it goes', icon: 'i-lucide-map-pin', stage: 5 })
  steps.push({ title: 'Review', description: 'Confirm and register', icon: 'i-lucide-clipboard-check', stage: 3 })
  return steps
})

const stepper = useTemplateRef('itemStepper')
const { mutateAsync: createItemAsync } = createItem()
const { mutateAsync: registerExpectedItemAsync } = registerExpectedItem()
const { mutateAsync: createItemBatchAsync, isLoading: isCreatingItemBatch } = createItemBatch()
const { mutateAsync: registerExpectedItemBatchAsync, isLoading: isRegisteringItemBatch } = registerExpectedItemBatch()
const isCreatingBatch = computed(() => isCreatingItemBatch.value || isRegisteringItemBatch.value)
const notReceived = ref(false)
const { isPlanning, planNewObject, isAddingObject } = usePlanningSession()
// A batch names its items per row (generated or scanned), so the prefix is only required for one item.
const itemFormSchema = toTypedSchema(
  createItemSchema
    .omit({ parentSlug: true, parentKind: true, position: true, projectIds: true })
    .extend({ name: z.string() })
    .superRefine((value, ctx) => {
      if (!isBatch.value && !value.name.trim()) {
        ctx.addIssue({ code: 'custom', path: ['name'], message: 'Item name is required' })
      }
    })
)
const { showWarning } = useFirnToast()

const defaultInitialValues: CreateItemFormValues = {
  category: 'cryovial',
  classification: undefined,
  name: '',
  label: '',
  description: '',
  quantity: undefined,
  unit: '',
  concentration: undefined,
  concentrationUnit: '',
  temperatureCategory: undefined,
  temperatureCelsius: undefined,
  arrivalDate: '',
  openingDate: '',
  expiryDate: '',
  lotNumber: '',
  barcode: '',
  templateId: '',
  notes: '',
  metadata: undefined
}

const formInitialValues: CreateItemFormValues = {
  ...defaultInitialValues,
  ...structuredClone(props.initialValues ?? {})
}

const { handleSubmit, validate, errors, resetForm, values } = useForm({
  validationSchema: itemFormSchema,
  initialValues: formInitialValues,
  keepValuesOnUnmount: true
})

const { value: categoryValue, setValue: setCategoryValue } = useField<ItemType>('category')
const { value: classificationValue, setValue: setClassificationValue } = useField<string | undefined>('classification')
const { value: quantityValue, setValue: setQuantityValue } = useField<number | undefined>('quantity')
const { value: concentrationValue, setValue: setConcentrationValue } = useField<number | undefined>('concentration')
const { value: temperatureValue, setValue: setTemperatureValue } = useField<number | undefined>('temperatureCelsius')
const { value: temperatureCategoryValue, setValue: setTemperatureCategoryValue } = useField<TemperatureCategory | undefined>('temperatureCategory')
const { value: barcodeValue, setValue: setBarcodeValue } = useField<string | undefined>('barcode')

// UI-only mode. Clone sources never carry a barcode, so the default is generation.
const barcodeMode = ref<BarcodeMode>(props.initialValues?.barcode ? 'existing' : 'generate')
const barcodeStepError = ref('')

const {
  state: acceptanceState,
  asyncStatus: acceptanceStatus
} = useQueryColada(() => ({
  ...acceptedItemCapacityQuery({ parentSlug: props.parentSlug, parentKind: props.parentKind }),
  enabled: props.parentKind === 'container'
}))

const isLoadingAcceptance = computed(() =>
  props.parentKind === 'container'
  && acceptanceStatus.value === 'loading'
  && acceptanceState.value.status !== 'success'
)
const acceptanceError = computed(() =>
  props.parentKind === 'container' && acceptanceState.value.status === 'error'
    ? acceptanceState.value.error?.message ?? 'Something went wrong while checking item capacity.'
    : undefined
)
const availableCapacity = computed(() =>
  props.parentKind === 'container' && acceptanceState.value.status === 'success'
    ? acceptanceState.value.data.filter(entry => entry.free > 0)
    : []
)
const availableCategories = computed<SelectOption<ItemType>[]>(() =>
  props.parentKind === 'equipment'
    ? ITEM_TYPE_OPTIONS
    : availableCapacity.value.map((entry) => {
        const category = entry.type as ItemType
        return { value: category, label: `${ITEM_TYPE_LABELS[category]} (${entry.free} left)` }
      })
)
const acceptanceBlocked = computed(() =>
  props.parentKind === 'container'
  && !isLoadingAcceptance.value
  && !acceptanceError.value
  && availableCategories.value.length === 0
)
const selectedCategoryLabel = computed(() => ITEM_TYPE_LABELS[categoryValue.value] ?? '—')
const quantityInputValue = computed(() => quantityValue.value == null ? '' : String(quantityValue.value))
const concentrationInputValue = computed(() => concentrationValue.value == null ? '' : String(concentrationValue.value))
const temperatureInputValue = computed(() => temperatureValue.value == null ? '' : String(temperatureValue.value))
const showCustomTemperature = computed(() => temperatureCategoryValue.value === 'other')

// Batch registration: N items share one definition; their names and barcodes are listed per row.
const MAX_BATCH_COUNT = 100
/* `scanned` rows hold a label read from the item itself; scanning fills the next row that is not. */
type BatchRow = { name: string, barcode: string, scanned: boolean }

const count = ref(1)
const numbering = ref<BatchNumbering>('number')
const startAt = ref(1)
const useNameAsBarcode = ref(false)
const batchRows = ref<BatchRow[]>([])
const namesStepError = ref('')
// The registered items of a finished batch, shown instead of the stepper.
const createdBatch = ref<{ items: DisplayInventoryItem[], scattered: boolean } | null>(null)

// A container can only take what it has free of the chosen type; the server checks again.
const maxCount = computed(() => {
  if (props.parentKind !== 'container') return MAX_BATCH_COUNT
  const free = availableCapacity.value.find(entry => entry.type === categoryValue.value)?.free
  return Math.max(1, Math.min(MAX_BATCH_COUNT, free ?? MAX_BATCH_COUNT))
})
// Planning registers one object per step, so a batch is not offered while planning.
const batchCount = computed(() => isPlanning.value ? 1 : Math.min(count.value, maxCount.value))
const isBatch = computed(() => batchCount.value > 1)
const countDescription = computed(() => {
  if (isPlanning.value) return 'Not available while planning: a step adds one object.'
  if (props.parentKind === 'container') return `Up to ${maxCount.value} fit in this container.`
  return 'Several items with the same details, numbered automatically.'
})
const firstBatchName = computed(() =>
  generateBatchNames({ prefix: values.name ?? '', numbering: numbering.value, start: startAt.value, count: 1 })[0] ?? '')

watch(maxCount, (max) => {
  if (count.value > max) count.value = max
})

function proposedNames(count: number): string[] {
  return generateBatchNames({ prefix: values.name ?? '', numbering: numbering.value, start: startAt.value, count })
}

// Changing the prefix, numbering or start proposes every name anew, dropping manual edits and scans.
watch([() => values.name, numbering, startAt], () => {
  batchRows.value = isBatch.value
    ? proposedNames(batchCount.value).map(name => ({ name, barcode: '', scanned: false }))
    : []
}, { immediate: true })

// Changing the count keeps what was edited or scanned and only adds or drops rows at the end.
watch(batchCount, (total) => {
  if (!isBatch.value) {
    batchRows.value = []
    return
  }
  const names = proposedNames(total)
  batchRows.value = Array.from({ length: total }, (_, index) =>
    batchRows.value[index] ?? { name: names[index] ?? '', barcode: '', scanned: false })
})

const scannedCount = computed(() => batchRows.value.filter(row => row.scanned).length)

/* A scanned label becomes the next free row's name and barcode; `raw` keeps its case, e.g. P12345P1. */
function onBatchScanned(code: string, raw: string) {
  if (batchRows.value.some(row => normalizeBarcode(rowBarcode(row)) === code)) {
    showWarning(`"${raw}" is already in the list.`, 'Label already scanned')
    return
  }
  const row = batchRows.value.find(candidate => !candidate.scanned)
  if (!row) {
    showWarning(`All ${batchRows.value.length} rows are filled. Raise the number of items on the first step to scan more.`, 'List is full')
    return
  }
  row.name = raw
  row.barcode = raw
  row.scanned = true
}

function rowBarcode(row: BatchRow): string {
  return useNameAsBarcode.value ? row.name : row.barcode
}

const batchEntries = computed(() => batchRows.value.map(row => ({
  name: row.name.trim(),
  barcode: rowBarcode(row).trim() || undefined
})))

const duplicateBarcodes = computed(() => {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const entry of batchEntries.value) {
    const key = normalizeBarcode(entry.barcode ?? '')
    if (key) (seen.has(key) ? duplicates : seen).add(key)
  }
  return duplicates
})

function isDuplicateBarcode(row: BatchRow): boolean {
  const key = normalizeBarcode(rowBarcode(row))
  return key.length > 0 && duplicateBarcodes.value.has(key)
}

function onCountUpdate(value: unknown) {
  const parsed = Math.trunc(Number(value))
  count.value = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), maxCount.value) : 1
}

function onStartAtUpdate(value: unknown) {
  const parsed = Math.trunc(Number(value))
  startAt.value = Number.isFinite(parsed) ? Math.max(parsed, 1) : 1
}

function onNumberingUpdate(value: unknown) {
  const resolved = resolveBatchNumberingFromSelect(value)
  if (resolved) numbering.value = resolved
}

function nextFromNames() {
  if (batchEntries.value.some(entry => !entry.name)) {
    namesStepError.value = 'Every item needs a name.'
    return
  }
  if (duplicateBarcodes.value.size > 0) {
    namesStepError.value = 'A barcode is used more than once.'
    return
  }
  namesStepError.value = ''
  stepper.value?.nextStep()
}

watch(availableCategories, (categories) => {
  if (categories.length === 0) return
  if (!categories.some(option => option.value === categoryValue.value)) {
    setCategoryValue(categories[0]!.value)
  }
}, { immediate: true })

function resolveClassification(value: unknown): string | undefined {
  if (typeof value === 'string' && CLASSIFICATION_OPTIONS.some(option => option.value === value)) return value
  if (value && typeof value === 'object' && 'value' in value) {
    const selected = (value as { value?: unknown }).value
    if (typeof selected === 'string' && CLASSIFICATION_OPTIONS.some(option => option.value === selected)) return selected
  }
  return undefined
}

function resolveNullableNumber(value: unknown): number | undefined {
  if (value === '' || value == null) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function onCategoryUpdate(value: unknown) {
  const category = resolveItemTypeFromSelect(value)
  if (category && availableCategories.value.some(option => option.value === category)) setCategoryValue(category)
}

function onTemperatureCategoryUpdate(value: unknown) {
  const resolved = resolveTemperatureCategoryFromSelect(value)
  setTemperatureCategoryValue(resolved ?? undefined)
  if (resolved !== 'other') setTemperatureValue(undefined)
}

function onTemperatureUpdate(value: unknown) {
  setTemperatureValue(resolveNullableNumber(value))
}

function onBarcodeModeUpdate(value: unknown) {
  const resolved = resolveBarcodeModeFromSelect(value)
  if (!resolved) return
  barcodeMode.value = resolved
  // Drop any captured code when reverting to generation so a stale value is never
  // sent, and clear the step error tied to the abandoned mode.
  if (resolved === 'generate') setBarcodeValue('')
  barcodeStepError.value = ''
}

function onBarcodeScanned(code: string) {
  setBarcodeValue(code)
  if (normalizeBarcode(code)) barcodeStepError.value = ''
}

async function nextFromBarcode() {
  if (!normalizeBarcode(barcodeValue.value ?? '')) {
    barcodeStepError.value = 'Scan or type a barcode, or go back to generate one automatically.'
    return
  }
  barcodeStepError.value = ''
  stepper.value?.nextStep()
}

function resetToFirstStep() {
  stepper.value?.goToStep(0)
}

async function validateStep(requiredFields: readonly StepField[]): Promise<boolean> {
  await validate()
  const stageErrors: Record<string, unknown> = {}
  for (const field of requiredFields) {
    if (errors.value[field]) stageErrors[field] = errors.value[field]
  }
  if (Object.keys(stageErrors).length === 0) return true
  await focusFirstFormFieldError(stageErrors)
  return false
}

async function nextFromStep1() {
  if (await validateStep(STEP1_FIELDS)) stepper.value?.nextStep()
}

// Optional explicit grid slot chosen in the slot picker (null → server auto-places).
const chosenPosition = ref<GridPosition | null>(null)

const placementSummary = computed(() => {
  if (notReceived.value && !isPlanning.value) return 'Not received yet'
  return chosenPosition.value ? `Slot ${chosenPosition.value.label}` : 'Automatic'
})

const onSubmit = handleSubmit(async (formValues) => {
  const definition = {
    ...formValues,
    // Only forward a supplied label in "existing" mode; otherwise omit it so the
    // server issues a fresh barcode. Server-side uniqueness/format checks remain
    // authoritative.
    barcode: barcodeMode.value === 'existing' ? formValues.barcode : undefined
  }
  if (isBatch.value) {
    await submitBatch(formValues)
    return
  }
  if (isPlanning.value) {
    try {
      await planNewObject({
        object: { kind: 'item', definition },
        destination: { kind: props.parentKind, slug: props.parentSlug, position: chosenPosition.value }
      })
    }
    catch {
      return // The mutation has shown the reason; keep the entered values.
    }
    onRegistered()
    return
  }
  // Something not received yet has no parent or position; the server stores it nowhere.
  const result = notReceived.value
    ? await registerExpectedItemAsync(definition)
    : await createItemAsync({
        ...definition,
        parentSlug: props.parentSlug,
        parentKind: props.parentKind,
        position: chosenPosition.value ?? undefined
      })
  if (result) onRegistered()
})

/* Register the batch; the mutation has shown the reason when it fails, and the values stay. */
async function submitBatch(formValues: CreateItemFormValues) {
  const { name: _prefix, barcode: _barcode, ...shared } = formValues
  const entries = batchEntries.value
  try {
    createdBatch.value = notReceived.value
      ? { items: await registerExpectedItemBatchAsync({ ...shared, entries }), scattered: false }
      : await createItemBatchAsync({
          ...shared,
          parentSlug: props.parentSlug,
          parentKind: props.parentKind,
          startPosition: chosenPosition.value ?? undefined,
          entries
        })
  }
  catch {
    // Nothing to do: the error toast is shown by the mutation.
  }
}

function onRegistered() {
  count.value = 1
  numbering.value = 'number'
  startAt.value = 1
  useNameAsBarcode.value = false
  namesStepError.value = ''
  createdBatch.value = null
  chosenPosition.value = null
  notReceived.value = false
  resetForm()
  barcodeMode.value = 'generate'
  barcodeStepError.value = ''
  resetToFirstStep()
  emit('created')
}

async function onValidatingSubmit() {
  await validate()
  await focusFirstFormFieldError(errors.value)
  onSubmit()
}
</script>

<template>
  <div>
    <NCard
      v-if="createdBatch"
      :title="`${createdBatch.items.length} items registered`"
      :description="createdBatch.items[0]?.parentRef ? `Stored in ${createdBatch.items[0].parentRef.name}.` : 'Registered as awaiting placement.'"
      card="soft-gray"
      :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
    >
      <NAlert
        v-if="createdBatch.scattered"
        alert="border-warning"
        title="Items are not side by side"
        description="No contiguous run of free slots was available, so the next free slots were used."
        icon="i-lucide-triangle-alert"
      />
      <ul class="divide-y divide-gray-200 dark:divide-gray-800 text-sm">
        <li
          v-for="created in createdBatch.items"
          :key="created.slug"
          class="flex items-center justify-between gap-4 py-2"
        >
          <NuxtLink
            :to="`/inventory/items/${encodeURIComponent(created.slug)}/details`"
            class="font-medium text-primary-400 dark:text-primary-600"
          >
            {{ created.name }}
          </NuxtLink>
          <span class="text-muted">
            {{ created.position ? `Slot ${created.position.label}` : '' }}
            {{ created.barcode ?? '' }}
          </span>
        </li>
      </ul>
      <div class="flex justify-between">
        <DialogPrintBarcodes
          :entities="createdBatch.items.map(created => ({ entityKind: 'item' as const, slug: created.slug, name: created.name, barcode: created.barcode }))"
        />
        <NButton
          type="button"
          label="Done"
          btn="soft-primary hover:outline-primary"
          leading="i-lucide-check"
          @click="onRegistered()"
        />
      </div>
    </NCard>
    <NAlert
      v-else-if="isLoadingAcceptance"
      alert="border-gray"
      title="Checking item capacity..."
      description="Determining which item types this container can still accept."
      icon="i-lucide-loader-2"
    />
    <NAlert
      v-else-if="acceptanceError"
      alert="border-error"
      title="Could not check capacity"
      :description="acceptanceError"
      icon="i-lucide-alert-circle"
    />
    <NAlert
      v-else-if="acceptanceBlocked"
      alert="border-warning"
      title="No free item capacity"
      description="This container does not accept any item type with free capacity. Free a slot or adjust its capacity before registering an item."
      icon="i-lucide-package-x"
    />

    <NStepper
      v-else
      ref="itemStepper"
      :items="items"
    >
      <template #content="{ item }">
        <div :class="UI_STEPPER_CONTENT">
          <form
            v-if="item.stage === 1"
            class="mx-auto p-4 space-y-4 w-full"
            @submit.prevent="nextFromStep1()"
          >
            <NCard
              title="Item basics"
              description="Set the item type and visible labels."
              card="outline-gray"
              :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
            >
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <NFormField
                  name="category"
                  label="Item type"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NSelect
                    :model-value="categoryValue"
                    :items="availableCategories"
                    by="value"
                    @update:model-value="onCategoryUpdate"
                  />
                </NFormField>
                <NFormField
                  name="classification"
                  label="Classification"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NSelect
                    :model-value="classificationValue"
                    :items="CLASSIFICATION_OPTIONS"
                    by="value"
                    @update:model-value="(value: unknown) => setClassificationValue(resolveClassification(value))"
                  />
                </NFormField>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <NFormField
                  name="name"
                  :label="isBatch ? 'Name prefix' : 'Name'"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput :placeholder="isBatch ? 'e.g. P12345P (optional when scanning)' : 'e.g. Sample batch 42'" />
                </NFormField>
                <NFormField
                  name="label"
                  label="Additional label"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE, formDescription: 'text-muted' }"
                >
                  <NInput placeholder="Optional" />
                </NFormField>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <NFormGroup
                  label="Barcode"
                  description="Automatically generate or scan existing"
                  :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NSelect
                    :model-value="barcodeMode"
                    :disabled="isBatch"
                    :items="BARCODE_MODE_OPTIONS"
                    by="value"
                    @update:model-value="onBarcodeModeUpdate"
                  />
                </NFormGroup>
                <NFormGroup
                  label="Number of items"
                  :description="countDescription"
                  :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE, formGroupDescription: 'text-muted' }"
                >
                  <NInput
                    :model-value="String(count)"
                    type="number"
                    min="1"
                    :max="maxCount"
                    step="1"
                    :disabled="isPlanning"
                    @update:model-value="onCountUpdate"
                  />
                </NFormGroup>
              </div>
              <template v-if="isBatch">
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <NSeparator
                    class="col-span-1 sm:col-span-2"
                    label="Batch configuration"
                  />
                  <NFormGroup
                    label="Batch increment scheme"
                    description="Select the batch numbering pattern"
                    :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                  >
                    <NSelect
                      :model-value="numbering"
                      :items="BATCH_NUMBERING_OPTIONS"
                      by="value"
                      @update:model-value="onNumberingUpdate"
                    />
                  </NFormGroup>
                  <NFormGroup
                    label="Choose the offset to start from"
                    :description="`First name: ${firstBatchName}`"
                    :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE, formGroupDescription: 'text-muted' }"
                  >
                    <NInput
                      :model-value="String(startAt)"
                      type="number"
                      min="1"
                      step="1"
                      @update:model-value="onStartAtUpdate"
                    />
                  </NFormGroup>
                </div>
              </template>
              <NFormField
                name="description"
                label="Description"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
              >
                <NInput
                  type="textarea"
                  :rows="3"
                  placeholder="Optional metadata describing the item."
                />
              </NFormField>
            </NCard>
            <div class="flex justify-between">
              <div>
                <slot name="cancel" />
              </div>
              <NButton
                type="submit"
                label="Next"
                btn="soft-primary hover:outline-primary"
                trailing="i-lucide-arrow-right"
              />
            </div>
          </form>

          <form
            v-else-if="item.stage === 2"
            class="mx-auto p-4 space-y-4 w-full"
            @submit.prevent="stepper?.nextStep()"
          >
            <NCard
              title="Item details"
              description="Add optional quantity, identification and date details."
              card="outline-gray"
              :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
            >
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <NFormField
                  name="quantity"
                  label="Quantity"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput
                    :model-value="quantityInputValue"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Optional"
                    @update:model-value="(value: unknown) => setQuantityValue(resolveNullableNumber(value))"
                  />
                </NFormField>
                <NFormField
                  name="unit"
                  label="Unit"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput placeholder="e.g. µL, mg" />
                </NFormField>
                <NFormField
                  name="concentration"
                  label="Concentration"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput
                    :model-value="concentrationInputValue"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Optional"
                    @update:model-value="(value: unknown) => setConcentrationValue(resolveNullableNumber(value))"
                  />
                </NFormField>
                <NFormField
                  name="concentrationUnit"
                  label="Concentration unit"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput placeholder="e.g. ng/µL" />
                </NFormField>
                <NFormField
                  name="temperatureCategory"
                  label="Temperature"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NSelect
                    :model-value="temperatureCategoryValue"
                    :items="TEMPERATURE_CATEGORY_OPTIONS"
                    by="value"
                    placeholder="Optional"
                    @update:model-value="onTemperatureCategoryUpdate"
                  />
                </NFormField>
                <NFormField
                  v-if="showCustomTemperature"
                  name="temperatureCelsius"
                  label="Custom temperature (°C)"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput
                    :model-value="temperatureInputValue"
                    type="number"
                    step="0.1"
                    placeholder="e.g. -150"
                    @update:model-value="onTemperatureUpdate"
                  />
                </NFormField>
                <NFormField
                  name="lotNumber"
                  label="Lot number"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput placeholder="Optional" />
                </NFormField>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                <NFormField
                  name="arrivalDate"
                  label="Arrival date"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput type="date" />
                </NFormField>
                <NFormField
                  name="openingDate"
                  label="Opening date"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput type="date" />
                </NFormField>
                <NFormField
                  name="expiryDate"
                  label="Expiry date"
                  :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
                >
                  <NInput type="date" />
                </NFormField>
              </div>
              <NFormField
                name="notes"
                label="Notes for the action log entry"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
              >
                <NInput
                  type="textarea"
                  :rows="3"
                  placeholder="Optional notes for the action log."
                />
              </NFormField>
            </NCard>
            <div class="flex justify-between">
              <div class="flex gap-2">
                <slot name="cancel" />
                <NButton
                  type="button"
                  label="Previous"
                  btn="soft-gray hover:outline-gray"
                  leading="i-lucide-arrow-left"
                  @click="stepper?.prevStep()"
                />
              </div>
              <NButton
                type="submit"
                label="Next"
                btn="soft-primary hover:outline-primary"
                trailing="i-lucide-arrow-right"
              />
            </div>
          </form>

          <form
            v-else-if="item.stage === 4"
            class="mx-auto p-4 space-y-4 w-full"
            @submit.prevent="nextFromBarcode()"
          >
            <NCard
              title="Existing barcode"
              description="Scan or type the label already on this item. External vendor labels are accepted; Firn checks that the code is unique when the item is registered."
              card="outline-gray"
              :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
            >
              <BarcodeInventoryScanner
                :model-value="barcodeValue ?? ''"
                placeholder="Scan or type the item barcode"
                @update:model-value="setBarcodeValue"
                @scanned="onBarcodeScanned"
              />
              <p
                v-if="barcodeStepError"
                class="text-sm text-error"
              >
                {{ barcodeStepError }}
              </p>
            </NCard>
            <div class="flex justify-between">
              <div class="flex gap-2">
                <slot name="cancel" />
                <NButton
                  type="button"
                  label="Previous"
                  btn="soft-gray hover:outline-gray"
                  leading="i-lucide-arrow-left"
                  @click="stepper?.prevStep()"
                />
              </div>
              <NButton
                type="submit"
                label="Next"
                btn="soft-primary hover:outline-primary"
                trailing="i-lucide-arrow-right"
              />
            </div>
          </form>

          <form
            v-else-if="item.stage === 6"
            class="mx-auto p-4 space-y-4 w-full"
            @submit.prevent="nextFromNames()"
          >
            <NCard
              title="Names and barcodes"
              description="Scan each label, or edit the names by hand. A scanned label fills the next free row as both name and barcode. A blank barcode is generated on registration. Changing the prefix, numbering or start on the first step proposes the names again."
              card="outline-gray"
              :una="{ cardContent: 'space-y-3', cardDescription: 'text-muted' }"
            >
              <BarcodeInventoryScanner
                continuous
                clear-on-scan
                placeholder="Scan the next label"
                @scanned="onBatchScanned"
              />
              <p class="text-sm text-muted">
                {{ scannedCount }} of {{ batchRows.length }} scanned
              </p>
              <NCheckbox
                label="Use the name as barcode"
                :model-value="useNameAsBarcode"
                @update:model-value="(value: boolean | 'indeterminate') => useNameAsBarcode = value === true"
              />
              <div class="grid grid-cols-[2rem_1fr_1fr] items-center gap-2">
                <span />
                <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                  Name
                </p>
                <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                  Barcode
                </p>
                <template
                  v-for="(row, index) in batchRows"
                  :key="index"
                >
                  <NIcon
                    v-if="row.scanned"
                    name="i-lucide-check"
                    class="text-primary-500"
                  />
                  <span
                    v-else
                    class="text-sm text-muted"
                  >{{ index + 1 }}</span>
                  <NInput
                    :model-value="row.name"
                    placeholder="Name"
                    @update:model-value="(value: unknown) => row.name = String(value ?? '')"
                  />
                  <NInput
                    :model-value="rowBarcode(row)"
                    :disabled="useNameAsBarcode"
                    placeholder="Generated"
                    @update:model-value="(value: unknown) => row.barcode = String(value ?? '')"
                  />
                  <p
                    v-if="isDuplicateBarcode(row)"
                    class="col-start-3 text-xs text-error"
                  >
                    This barcode is used more than once.
                  </p>
                </template>
              </div>
              <p
                v-if="namesStepError"
                class="text-sm text-error"
              >
                {{ namesStepError }}
              </p>
            </NCard>
            <div class="flex justify-between">
              <div class="flex gap-2">
                <slot name="cancel" />
                <NButton
                  type="button"
                  label="Previous"
                  btn="soft-gray hover:outline-gray"
                  leading="i-lucide-arrow-left"
                  @click="stepper?.prevStep()"
                />
              </div>
              <NButton
                type="submit"
                label="Next"
                btn="soft-primary hover:outline-primary"
                trailing="i-lucide-arrow-right"
              />
            </div>
          </form>

          <form
            v-else-if="item.stage === 5"
            class="mx-auto p-4 space-y-4 w-full"
            @submit.prevent="stepper?.nextStep()"
          >
            <FormInventoryPlacement
              v-model:not-received="notReceived"
              v-model:position="chosenPosition"
              :parent-slug="parentSlug"
              :parent-kind="parentKind"
              child-kind="item"
              :batch-count="batchCount"
            />
            <div class="flex justify-between">
              <div class="flex gap-2">
                <slot name="cancel" />
                <NButton
                  type="button"
                  label="Previous"
                  btn="soft-gray hover:outline-gray"
                  leading="i-lucide-arrow-left"
                  @click="stepper?.prevStep()"
                />
              </div>
              <NButton
                type="submit"
                label="Next"
                btn="soft-primary hover:outline-primary"
                trailing="i-lucide-arrow-right"
              />
            </div>
          </form>

          <form
            v-else
            class="mx-auto p-4 space-y-4 w-full"
            @submit.prevent="onValidatingSubmit()"
          >
            <NCard
              title="Review"
              description="Confirm the item before registering it."
              card="soft-gray"
              :una="{ cardDescription: 'text-muted' }"
            >
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4 text-sm">
                <div>
                  <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                    Type
                  </p><p class="font-medium">
                    {{ selectedCategoryLabel }}
                  </p>
                </div>
                <div>
                  <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                    Classification
                  </p><p class="font-medium">
                    {{ values.classification || '—' }}
                  </p>
                </div>
                <div>
                  <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                    Name
                  </p><p class="font-medium">
                    {{ isBatch ? `${batchCount} items` : values.name || '—' }}
                  </p>
                </div>
                <div>
                  <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                    Quantity
                  </p><p class="font-medium">
                    {{ values.quantity == null ? '—' : `${values.quantity}${values.unit ? ` ${values.unit}` : ''}` }}
                  </p>
                </div>
                <div>
                  <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                    Lot number
                  </p><p class="font-medium">
                    {{ values.lotNumber || '—' }}
                  </p>
                </div>
                <div>
                  <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                    Temperature
                  </p><p class="font-medium">
                    {{ formatTemperature(values.temperatureCategory ?? null, values.temperatureCelsius ?? null) }}
                  </p>
                </div>
                <div>
                  <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                    Placement
                  </p><p class="font-medium">
                    {{ placementSummary }}
                  </p>
                </div>
                <div>
                  <p :class="EQUIPMENT_FORM_LABEL_STYLE">
                    Barcode
                  </p><p class="font-medium">
                    {{ isBatch ? 'Per item, see below' : barcodeMode === 'existing' ? (values.barcode || '—') : 'Generated on registration' }}
                  </p>
                </div>
              </div>
              <ul
                v-if="isBatch"
                class="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1 text-sm"
              >
                <li
                  v-for="(entry, index) in batchEntries"
                  :key="index"
                >
                  <span class="font-medium">{{ entry.name }}</span>
                  <span class="text-muted"> · {{ entry.barcode ?? 'barcode generated' }}</span>
                </li>
              </ul>
            </NCard>
            <p
              v-if="isPlanning"
              class="text-sm text-muted"
            >
              The item is registered right away as awaiting placement, and a step placing it here is added to your task.
            </p>
            <div class="flex justify-between">
              <div class="flex gap-2">
                <slot name="cancel" />
                <NButton
                  type="button"
                  label="Previous"
                  btn="soft-gray hover:outline-gray"
                  leading="i-lucide-arrow-left"
                  @click="stepper?.prevStep()"
                />
              </div>
              <NButton
                type="submit"
                :label="isPlanning ? 'Plan new item' : isBatch ? `Register ${batchCount} items` : props.submitLabel ?? 'Register item'"
                :loading="isAddingObject || isCreatingBatch"
                btn="soft-primary hover:outline-primary"
                trailing="i-lucide-package-plus"
              />
            </div>
          </form>
        </div>
      </template>
    </NStepper>

    <div
      v-if="isLoadingAcceptance || acceptanceError || acceptanceBlocked"
      class="mt-4"
    >
      <slot name="cancel" />
    </div>
  </div>
</template>
