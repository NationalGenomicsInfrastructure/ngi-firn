<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import type { ItemParentKind, ItemType } from '~~/schemas/inventory/items'
import type { InventoryClassificationType } from '~~/schemas/inventory/metadata'
import type { TemperatureCategory } from '~~/schemas/inventory/temperature'
import { MAX_ITEM_BATCH_SIZE } from '~~/schemas/inventory/items'
import { useIsPlanning } from '~/composables/usePlanningSession'
import type { SelectOption } from '~/utils/inventory/equipment'
import { CONTAINER_CLASSIFICATION_OPTIONS, resolveClassificationFromSelect } from '~/utils/inventory/container'
import { ITEM_TYPE_OPTIONS, resolveItemTypeFromSelect } from '~/utils/inventory/item'
import { ITEM_LOCATION_MODE_OPTIONS, ITEM_PARENT_KIND_OPTIONS, type ItemLocationMode } from '~/utils/inventory/location'
import { itemPlacementTargetsQuery } from '~/utils/queries/inventory/items'
import { TEMPERATURE_CATEGORY_OPTIONS, formatTemperature, resolveTemperatureCategoryFromSelect } from '~/utils/inventory/temperature'

/*
 * What the user wants to store, asked before where: the bar turns it into the parents that can take
 * it. The temperature numeric only counts for the `other` category, like everywhere else.
 */
export interface ItemPlacementCriteria {
  category: ItemType | null
  classification: InventoryClassificationType | undefined
  temperatureCategory: TemperatureCategory | undefined
  temperatureCelsius: number | undefined
  count: number
}

/*
 * The bar above /inventory/items/add, written as a sentence. "Find a place for me" reads
 * "I want to store [3] of type [Plate] classified as [any] at [any temperature]" and lists the parents
 * that can take it as cards: the server filters by item type, temperature and free capacity for the
 * count, and classification only ranks. "I know the place" reads "I will put it in [equipment] [pick]".
 * The chosen parent is reported as `target` ("<kind>:<slug>") when found, or as `parentKind` and `slug`
 * when picked by hand.
 */
const props = defineProps<{ mode: ItemLocationMode }>()
const emit = defineEmits<{ 'update:mode': [value: ItemLocationMode] }>()

const criteria = defineModel<ItemPlacementCriteria>('criteria', { required: true })
const target = defineModel<string | undefined>('target')
const parentKind = defineModel<ItemParentKind>('parentKind', { required: true })
const slug = defineModel<string | null>('slug', { required: true })

const isPlanning = useIsPlanning()

/*
 * The look of the inline controls of the sentence. Kept here in a .vue file because UnoCSS only scans
 * those for classes (not .ts files, so a string in app/utils/ui.ts would never be generated).
 * Important modifiers because they override Una's select trigger and input wrapper.
 */
const SENTENCE_PILL = '!h-10 !rounded-full !border !border-primary-200 !bg-primary-50 !text-base !font-semibold !text-primary-700 dark:!border-primary-800 dark:!bg-primary-950/40 dark:!text-primary-300'
// Una's select trigger and input wrapper are full width by default; a pill only takes what it needs.
const SELECT_PILL = `${SENTENCE_PILL} !w-auto !shrink-0`
const COUNT_PILL = `${SENTENCE_PILL} !w-20 !shrink-0`
const DEGREES_PILL = `${SENTENCE_PILL} !w-24 !shrink-0`

const ANY = 'any'
const classificationOptions: SelectOption<string>[] = [{ value: ANY, label: 'any classification' }, ...CONTAINER_CLASSIFICATION_OPTIONS]
const temperatureOptions: SelectOption<string>[] = [{ value: ANY, label: 'any temperature' }, ...TEMPERATURE_CATEGORY_OPTIONS]

function patch(update: Partial<ItemPlacementCriteria>) {
  criteria.value = { ...criteria.value, ...update }
}

function onCategoryUpdate(value: unknown) {
  patch({ category: resolveItemTypeFromSelect(value) })
}

function onClassificationUpdate(value: unknown) {
  patch({ classification: resolveClassificationFromSelect(value) ?? undefined })
}

function onTemperatureUpdate(value: unknown) {
  const resolved = resolveTemperatureCategoryFromSelect(value) ?? undefined
  patch({ temperatureCategory: resolved, temperatureCelsius: resolved === 'other' ? criteria.value.temperatureCelsius : undefined })
}

function onTemperatureCelsiusUpdate(value: unknown) {
  const parsed = value === '' || value == null ? Number.NaN : Number(value)
  patch({ temperatureCelsius: Number.isFinite(parsed) ? parsed : undefined })
}

function onCountUpdate(value: unknown) {
  const parsed = Math.trunc(Number(value))
  patch({ count: Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), MAX_ITEM_BATCH_SIZE) : 1 })
}

function onParentKindUpdate(kind: ItemParentKind) {
  if (parentKind.value === kind) return
  parentKind.value = kind
  slug.value = null
}

// Planning adds one object per step, so a batch is not offered there (the item stepper says so too).
const count = computed(() => isPlanning.value ? 1 : criteria.value.count)
// An `other` temperature only narrows the list once its degrees are known.
const awaitingCelsius = computed(() => criteria.value.temperatureCategory === 'other' && criteria.value.temperatureCelsius == null)

const { state, asyncStatus } = useQueryColada(() => ({
  ...itemPlacementTargetsQuery({
    category: criteria.value.category ?? 'other',
    count: count.value,
    classification: criteria.value.classification,
    temperatureCategory: awaitingCelsius.value ? undefined : criteria.value.temperatureCategory,
    temperatureCelsius: criteria.value.temperatureCategory === 'other' ? criteria.value.temperatureCelsius : undefined
  }),
  enabled: props.mode === 'find' && criteria.value.category != null
}))

const isLoading = computed(() => asyncStatus.value === 'loading' && state.value.status !== 'success')
const errorMessage = computed(() => state.value.status === 'error'
  ? state.value.error?.message ?? 'Something went wrong while looking for locations.'
  : undefined)

const cards = computed(() => state.value.status === 'success'
  ? state.value.data.map(found => ({
      value: `${found.kind}:${found.slug}`,
      name: found.name,
      kind: found.kind,
      meta: [
        found.kind === 'equipment' ? 'Storage equipment' : 'Container',
        found.classification,
        formatTemperature(found.temperatureCategory, found.temperatureCelsius)
      ].filter(part => part && part !== '—').join(' · '),
      free: found.free == null ? 'Unlimited' : `${found.free} free`,
      bestMatch: criteria.value.classification != null && found.classification === criteria.value.classification
    }))
  : [])

// A criteria change can make the chosen location unsuitable; drop it rather than keep a stale choice.
watch(cards, (list) => {
  if (target.value && !list.some(card => card.value === target.value)) target.value = undefined
})
</script>

<template>
  <FilterBar
    title="New item"
    icon="i-lucide-package-plus"
    label="Where should the item go?"
  >
    <template #actions>
      <FormFieldSegmentedControl
        :model-value="mode"
        :options="ITEM_LOCATION_MODE_OPTIONS"
        label="How to choose the location"
        @update:model-value="emit('update:mode', $event)"
      />
    </template>

    <template #body>
      <div
        v-if="mode === 'find'"
        class="flex flex-wrap items-center gap-x-2.5 gap-y-3 py-2 text-lg"
      >
        <span>I want to store</span>
        <NInput
          :model-value="String(count)"
          type="number"
          min="1"
          :max="MAX_ITEM_BATCH_SIZE"
          step="1"
          aria-label="Number of items"
          :title="isPlanning ? 'Not available while planning: a step adds one object.' : undefined"
          :disabled="isPlanning"
          :una="{ inputWrapper: COUNT_PILL, input: 'text-center !bg-transparent' }"
          @update:model-value="onCountUpdate"
        />
        <span>of type</span>
        <NSelect
          :model-value="criteria.category ?? undefined"
          :items="ITEM_TYPE_OPTIONS"
          by="value"
          placeholder="choose a type"
          aria-label="Item type"
          :una="{ selectTrigger: SELECT_PILL }"
          @update:model-value="onCategoryUpdate"
        />
        <span>classified as</span>
        <NSelect
          :model-value="criteria.classification"
          :items="classificationOptions"
          by="value"
          placeholder="any classification"
          aria-label="Classification"
          :una="{ selectTrigger: SELECT_PILL }"
          @update:model-value="onClassificationUpdate"
        />
        <span>at</span>
        <NSelect
          :model-value="criteria.temperatureCategory"
          :items="temperatureOptions"
          by="value"
          placeholder="any temperature"
          aria-label="Storage temperature"
          :una="{ selectTrigger: SELECT_PILL }"
          @update:model-value="onTemperatureUpdate"
        />
        <template v-if="criteria.temperatureCategory === 'other'">
          <NInput
            :model-value="criteria.temperatureCelsius == null ? '' : String(criteria.temperatureCelsius)"
            type="number"
            step="0.1"
            placeholder="-150"
            aria-label="Custom temperature in °C"
            :una="{ inputWrapper: DEGREES_PILL, input: 'text-center !bg-transparent' }"
            @update:model-value="onTemperatureCelsiusUpdate"
          />
          <span>°C</span>
        </template>
      </div>

      <div
        v-else
        class="flex flex-wrap items-center gap-x-2.5 gap-y-3 py-2 text-lg"
      >
        <span>I will put it in</span>
        <FormFieldSegmentedControl
          :model-value="parentKind"
          :options="ITEM_PARENT_KIND_OPTIONS"
          label="Kind of parent"
          pill
          @update:model-value="onParentKindUpdate"
        />
        <SelectEquipment
          v-if="parentKind === 'equipment'"
          v-model="slug"
        />
        <SelectContainer
          v-else
          v-model="slug"
        />
      </div>
    </template>

    <template
      v-if="mode === 'find'"
      #default
    >
      <p
        v-if="criteria.category == null"
        class="text-sm text-muted"
      >
        Choose an item type to see where it can be stored.
      </p>
      <NAlert
        v-else-if="isLoading"
        alert="border-gray"
        title="Looking for locations..."
        description="Checking temperature and free capacity."
        icon="i-lucide-loader-2"
      />
      <NAlert
        v-else-if="errorMessage"
        alert="border-error"
        title="Could not look for locations"
        :description="errorMessage"
        icon="i-lucide-alert-circle"
      />
      <NAlert
        v-else-if="cards.length === 0"
        alert="border-warning"
        title="No suitable location"
        description="No equipment or container is active at this temperature and accepts this many items of this type. Try fewer items, or switch to “I know the place”."
        icon="i-lucide-package-x"
      />
      <div v-else>
        <div class="mb-3 flex items-baseline justify-between gap-4">
          <FilterLabel>{{ cards.length }} {{ cards.length === 1 ? 'place fits' : 'places fit' }}</FilterLabel>
          <span
            v-if="criteria.classification"
            class="text-sm text-muted"
          >Same classification first</span>
        </div>
        <div
          role="radiogroup"
          aria-label="Suitable locations"
          class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          <button
            v-for="card in cards"
            :key="card.value"
            type="button"
            role="radio"
            :aria-checked="card.value === target"
            class="flex flex-col gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="card.value === target ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'border-base bg-background hover:border-gray-400'"
            @click="target = card.value"
          >
            <span class="flex items-center gap-2.5">
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary-100 text-primary-700 dark:bg-primary-950 dark:text-primary-300">
                <NIcon
                  :name="card.kind === 'equipment' ? 'i-lucide-refrigerator' : 'i-lucide-package'"
                  class="h-4.5 w-4.5"
                />
              </span>
              <span class="min-w-0">
                <span class="block truncate text-sm font-semibold">{{ card.name }}</span>
                <span class="block truncate text-xs text-muted">{{ card.meta }}</span>
              </span>
            </span>
            <span class="flex w-full items-center justify-between gap-2">
              <span class="text-sm font-semibold">{{ card.free }}</span>
              <NBadge
                v-if="card.bestMatch"
                badge="soft-primary"
                label="Best match"
              />
            </span>
          </button>
        </div>
      </div>
    </template>
  </FilterBar>
</template>
