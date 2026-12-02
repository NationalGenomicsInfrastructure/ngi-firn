<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod'
import {
  createEquipmentSchema,
  type CreateEquipmentFormValues,
  type EquipmentItemCapacity
} from '~~/schemas/inventory/equipment'
import { createEquipment } from '~/utils/mutations/inventory/equipment'
import {
  EQUIPMENT_FORM_LABEL_STYLE,
  EQUIPMENT_TYPE_LABELS,
  EQUIPMENT_TYPE_OPTIONS,
  resolveEquipmentTypeFromSelect,
  resolveNullableNumberFromInput,
  type CapacityRow
} from '~/utils/inventory/equipment'
import { TEMPERATURE_CATEGORY_OPTIONS, formatTemperature, resolveTemperatureCategoryFromSelect } from '~/utils/inventory/temperature'
import type { TemperatureCategory } from '~~/schemas/inventory/temperature'
import { normalizeBarcode } from '~~/schemas/inventory/barcode'
import {
  BARCODE_MODE_OPTIONS,
  resolveBarcodeModeFromSelect,
  type BarcodeMode
} from '~/utils/inventory/barcode'
import { focusFirstFormFieldError } from '~/utils/inventory/room'

const props = defineProps<{
  roomSlug: string
  initialValues?: Partial<CreateEquipmentFormValues>
  submitLabel?: string
}>()

const emit = defineEmits<{
  created: []
}>()

const STEP1_FIELDS = ['equipmentType', 'name'] as const
type StepField = typeof STEP1_FIELDS[number]

const items = computed(() => {
  const steps = [
    {
      title: 'Basics',
      description: 'Set type and labels',
      icon: 'i-lucide-info',
      stage: 1
    },
    {
      title: 'Capacity',
      description: 'Set container capacities',
      icon: 'i-lucide-layers',
      stage: 2
    }
  ]
  // The scan step only exists when the user opts to record an existing label.
  if (barcodeMode.value === 'existing') {
    steps.push({
      title: 'Barcode',
      description: 'Scan the existing label',
      icon: 'i-lucide-scan-barcode',
      stage: 4
    })
  }
  steps.push({
    title: 'Hardware',
    description: 'Set optional hardware details',
    icon: 'i-lucide-cog',
    stage: 3
  })
  return steps
})

const stepper = useTemplateRef('equipmentStepper')
const { showError } = useFirnToast()
const { mutateAsync: createEquipmentAsync } = createEquipment()

const equipmentFormSchema = toTypedSchema(
  createEquipmentSchema.omit({ parentSlug: true, temperatureSensorId: true })
)

const defaultInitialValues: CreateEquipmentFormValues = {
  equipmentType: 'Freezer',
  name: '',
  label: '',
  description: '',
  barcode: '',
  capacity: [],
  itemCapacity: [],
  temperatureCategory: undefined,
  temperatureCelsius: undefined,
  manufacturer: '',
  model: '',
  serialNumber: '',
  isActive: true
}

const formInitialValues: CreateEquipmentFormValues = {
  ...defaultInitialValues,
  ...structuredClone(props.initialValues ?? {})
}

const { handleSubmit, validate, errors, resetForm, values } = useForm({
  validationSchema: equipmentFormSchema,
  initialValues: formInitialValues,
  keepValuesOnUnmount: true
})

const { value: equipmentTypeValue, setValue: setEquipmentTypeValue } = useField<string>('equipmentType')
const { value: temperatureValue, setValue: setTemperatureValue } = useField<number | undefined>('temperatureCelsius')
const { value: temperatureCategoryValue, setValue: setTemperatureCategoryValue } = useField<TemperatureCategory | undefined>('temperatureCategory')
const { value: capacityValue, setValue: setCapacityValue } = useField<CapacityRow[]>('capacity')
const { value: itemCapacityValue, setValue: setItemCapacityValue } = useField<EquipmentItemCapacity[]>('itemCapacity')
const { value: barcodeValue, setValue: setBarcodeValue } = useField<string | undefined>('barcode')

// UI-only mode. Clone sources never carry a barcode, so the default is generation.
const barcodeMode = ref<BarcodeMode>(props.initialValues?.barcode ? 'existing' : 'generate')
const barcodeStepError = ref('')

const temperatureInputValue = computed(() => temperatureValue.value == null ? '' : String(temperatureValue.value))
const showCustomTemperature = computed(() => temperatureCategoryValue.value === 'other')

const selectedTypeLabel = computed(() =>
  equipmentTypeValue.value ? EQUIPMENT_TYPE_LABELS[equipmentTypeValue.value as keyof typeof EQUIPMENT_TYPE_LABELS] : '—'
)

function onEquipmentTypeUpdate(value: unknown) {
  const resolved = resolveEquipmentTypeFromSelect(value)
  if (resolved) {
    setEquipmentTypeValue(resolved)
  }
}

function onTemperatureCategoryUpdate(value: unknown) {
  const resolved = resolveTemperatureCategoryFromSelect(value)
  setTemperatureCategoryValue(resolved ?? undefined)
  if (resolved !== 'other') setTemperatureValue(undefined)
}

function onTemperatureUpdate(value: unknown) {
  setTemperatureValue(resolveNullableNumberFromInput(value))
}

function onBarcodeModeUpdate(value: unknown) {
  const resolved = resolveBarcodeModeFromSelect(value)
  if (!resolved) return
  barcodeMode.value = resolved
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
  stepper?.value?.nextStep()
}

function resetToFirstStep() {
  // Jump directly instead of looping prevStep(): inside a synchronous loop the
  // component cannot re-render, so reka-ui's StepperRoot keeps computing from a
  // stale modelValue prop and re-emits the old index, making hasPrev() never
  // turn false (infinite loop that freezes the tab on steppers with 3+ steps).
  stepper?.value?.goToStep(0)
}

async function validateStep(requiredFields: readonly StepField[]): Promise<boolean> {
  await validate()
  const stageErrors: Record<string, unknown> = {}
  for (const field of requiredFields) {
    const error = errors.value[field]
    if (error) {
      stageErrors[field] = error
    }
  }
  if (Object.keys(stageErrors).length === 0) {
    return true
  }
  await focusFirstFormFieldError(stageErrors)
  return false
}

async function nextFromStep1() {
  const isValid = await validateStep(STEP1_FIELDS)
  if (isValid) {
    stepper?.value?.nextStep()
  }
}

const onSubmit = handleSubmit(async (formValues) => {
  try {
    const result = await createEquipmentAsync({
      ...formValues,
      // Only forward a supplied label in "existing" mode; otherwise omit it so the
      // server issues a fresh barcode.
      barcode: barcodeMode.value === 'existing' ? formValues.barcode : undefined,
      parentSlug: props.roomSlug
    })
    if (!result) {
      showError(`Equipment "${formValues.name}" could not be created.`, 'Equipment creation error')
      return
    }

    resetForm()
    barcodeMode.value = 'generate'
    barcodeStepError.value = ''
    resetToFirstStep()
    emit('created')
  }
  catch (error) {
    showError(`Equipment "${formValues.name}" could not be created: ${error}`, 'Equipment creation error')
  }
})

async function onValidatingSubmit() {
  await validate()
  await focusFirstFormFieldError(errors.value)
  onSubmit()
}
</script>

<template>
  <TaskPlanningNotice class="mb-6" />

  <NStepper
    ref="equipmentStepper"
    :items="items"
  >
    <template #content="{ item }">
      <div class="h-full flex flex-col p-2 sm:p-4 mx-auto">
        <form
          v-if="item.stage === 1"
          class="mx-auto p-4 space-y-4 w-full"
          @submit.prevent="nextFromStep1()"
        >
          <NCard
            title="Equipment basics"
            description="Set the type and visible labels."
            card="outline-gray"
            :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
          >
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <NFormField
                name="equipmentType"
                label="Equipment type"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
              >
                <NSelect
                  :model-value="equipmentTypeValue"
                  :items="EQUIPMENT_TYPE_OPTIONS"
                  by="value"
                  @update:model-value="onEquipmentTypeUpdate"
                />
              </NFormField>
              <NFormField
                name="isActive"
                label="Status"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE, formDescription: 'text-muted' }"
              >
                <NCheckbox label="Active?" />
              </NFormField>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <NFormField
                name="name"
                label="Name"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
              >
                <NInput placeholder="" />
              </NFormField>

              <NFormField
                name="label"
                label="Additional label"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE, formDescription: 'text-muted' }"
              >
                <NInput placeholder="" />
              </NFormField>
            </div>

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

            <NFormGroup
              label="Barcode"
              :una="{ formGroupLabel: EQUIPMENT_FORM_LABEL_STYLE }"
            >
              <NSelect
                :model-value="barcodeMode"
                :items="BARCODE_MODE_OPTIONS"
                by="value"
                @update:model-value="onBarcodeModeUpdate"
              />
            </NFormGroup>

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
              name="description"
              label="Description"
              :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
            >
              <NInput
                type="textarea"
                :rows="3"
                placeholder="Optional notes"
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
            title="Container capacity"
            description="Optionally set the maximum number of containers this equipment can hold, per type."
            card="outline-gray"
            :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
          >
            <FormFieldEquipmentCapacity
              :model-value="capacityValue"
              @update:model-value="setCapacityValue"
            />
            <NSeparator class="my-4" />
            <div class="flex items-center gap-2 mb-3">
              <NIcon
                name="i-lucide-test-tubes"
                class="text-muted"
              />
              <h4 class="text-sm font-semibold">
                Item capacity and storage
              </h4>
            </div>
            <FormFieldEquipmentItemCapacity
              :model-value="itemCapacityValue"
              @update:model-value="setItemCapacityValue"
            />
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
            description="Scan or type the label already on this equipment. External vendor labels are accepted; Firn checks that the code is unique when the equipment is created."
            card="outline-gray"
            :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
          >
            <BarcodeInventoryScanner
              :model-value="barcodeValue ?? ''"
              placeholder="Scan or type the equipment barcode"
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
          v-else
          class="mx-auto p-4 space-y-4 w-full"
          @submit.prevent="onValidatingSubmit()"
        >
          <NCard
            title="Hardware details"
            description="Optionally add manufacturer and serial information."
            card="outline-gray"
            :una="{ cardContent: 'space-y-4', cardDescription: 'text-muted' }"
          >
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
              <NFormField
                name="manufacturer"
                label="Manufacturer"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
              >
                <NInput placeholder="Optional" />
              </NFormField>

              <NFormField
                name="model"
                label="Model"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
              >
                <NInput placeholder="Optional" />
              </NFormField>

              <NFormField
                name="serialNumber"
                label="Serial number"
                :una="{ formLabel: EQUIPMENT_FORM_LABEL_STYLE }"
              >
                <NInput placeholder="Optional" />
              </NFormField>
            </div>
          </NCard>

          <NCard
            title="Review"
            description="Confirm the most important values before creating equipment."
            card="soft-gray"
            :una="{ cardDescription: 'text-muted' }"
          >
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4 text-sm">
              <div>
                <p class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium mb-0.5">
                  Type
                </p>
                <p class="font-medium">
                  {{ selectedTypeLabel }}
                </p>
              </div>
              <div>
                <p class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium mb-0.5">
                  Name
                </p>
                <p class="font-medium">
                  {{ values.name || '—' }}
                </p>
              </div>
              <div>
                <p class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium mb-0.5">
                  Label
                </p>
                <p class="font-medium">
                  {{ values.label || '—' }}
                </p>
              </div>
              <div>
                <p class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium mb-0.5">
                  Temperature
                </p>
                <p class="font-medium">
                  {{ formatTemperature(values.temperatureCategory ?? null, values.temperatureCelsius ?? null) }}
                </p>
              </div>
              <div>
                <p class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium mb-0.5">
                  Capacity
                </p>
                <p class="font-medium">
                  {{ values.capacity && values.capacity.length ? `${values.capacity.length} type${values.capacity.length === 1 ? '' : 's'}` : '—' }}
                </p>
              </div>
              <div>
                <p class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium mb-0.5">
                  Barcode
                </p>
                <p class="font-medium">
                  {{ barcodeMode === 'existing' ? (values.barcode || '—') : 'Generated on creation' }}
                </p>
              </div>
            </div>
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
            <TaskPlanningLock
              v-slot="{ locked }"
            >
              <NButton
                type="submit"
                :label="props.submitLabel ?? 'Create equipment'"
                btn="soft-primary hover:outline-primary"
                trailing="i-lucide-layers-plus"
                :disabled="locked"
              />
            </TaskPlanningLock>
          </div>
        </form>
      </div>
    </template>
  </NStepper>
</template>
