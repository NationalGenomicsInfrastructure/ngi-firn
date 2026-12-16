<script setup lang="ts">
import { moveTargetOption } from '~/utils/inventory/moveTarget'
import { relocationSteps } from '~/utils/tasks/planning'
import { placementActionFor } from '~~/schemas/inventory/metadata'
import { getActionTypeMeta } from '~/utils/inventory/actionLog'
import type { DisplayInventoryItem } from '~~/types/inventory'
import { locateItem as useLocateItemsMutation } from '~/utils/mutations/inventory/items'

const props = withDefaults(defineProps<{
  items: DisplayInventoryItem[]
  /* The likely next step of the page: a solid button instead of a soft one. */
  lead?: boolean
}>(), { lead: false })

const emit = defineEmits<{ done: [] }>()

const { showError } = useFirnToast()
const { isPlanning, plan, isAddingSteps } = usePlanningSession()

const FORM_LABEL_STYLE = UI_LABEL_STYLE

const isOpen = ref(false)
// Value encodes both parent kind and slug ("equipment:eq-abc").
const selectedTarget = ref<string | undefined>()

/*
 * One dialog for both ways of storing an unplaced item: lost ones are located, expected ones
 * placed. The caller only offers it for a selection sharing one of the two.
 */
const action = computed(() => (props.items[0] && placementActionFor(props.items[0].status)) ?? 'locate')
const verb = computed(() => getActionTypeMeta(action.value).progressive)
const unplacedAdjective = computed(() => action.value === 'place' ? 'expected' : 'lost')
const slugs = computed(() => props.items.map(c => c.slug))
const count = computed(() => props.items.length)

// Item location requires an explicit destination parent.
const { state: targetsState, asyncStatus: targetsStatus } = useItemMoveTargets(() => slugs.value, () => isOpen.value)

const targetOptions = computed(() =>
  targetsState.value.status === 'success'
    ? targetsState.value.data.map(moveTargetOption)
    : []
)

const isLoadingTargets = computed(() => targetsStatus.value === 'loading')

/*
 * Placing an expected item is its arrival, so the date is stamped by default (opt-out). Not
 * offered for `locate` (lost items arrived long ago). A planned placement has no date yet: its
 * step stamps the day it is recorded as done.
 */
const offersArrivalDate = computed(() => action.value === 'place')
const setArrivalDate = ref(true)
const arrivalDate = ref(todayIsoDate())

function todayIsoDate(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const isLocateDisabled = computed(() => {
  if (count.value === 0) return true
  if (offersArrivalDate.value && !isPlanning.value && setArrivalDate.value && !arrivalDate.value) return true
  return isLoadingTargets.value || targetOptions.value.length === 0 || selectedTarget.value == null
})

watch(isOpen, () => {
  if (isOpen.value) {
    setArrivalDate.value = true
    arrivalDate.value = todayIsoDate()
  }
  if (isOpen.value && !selectedTarget.value) {
    selectedTarget.value = targetOptions.value[0]?.value
  }
})

watch(targetOptions, (options) => {
  if (!isOpen.value) return
  if (!selectedTarget.value && options.length > 0) {
    selectedTarget.value = options[0]?.value
  }
})

function onDialogOpenChange(open: boolean) {
  isOpen.value = open
}

function onTargetUpdate(value: unknown) {
  if (typeof value === 'string') {
    selectedTarget.value = value
    return
  }
  if (value && typeof value === 'object' && 'value' in value) {
    const optionValue = (value as { value?: unknown }).value
    if (typeof optionValue === 'string') {
      selectedTarget.value = optionValue
    }
  }
}

const { mutateAsync: locateItemsAsync, isLoading } = useLocateItemsMutation()

async function handleLocate() {
  let newParentSlug: string | null = null
  let newParentKind: 'equipment' | 'container' | null = null

  if (!selectedTarget.value) {
    showError('Please select a destination location.', `${verb.value} items`)
    return
  }
  const separatorIndex = selectedTarget.value.indexOf(':')
  const kind = selectedTarget.value.slice(0, separatorIndex)
  const slug = selectedTarget.value.slice(separatorIndex + 1)
  if ((kind !== 'equipment' && kind !== 'container') || !slug) {
    showError('Please select a valid destination location.', `${verb.value} items`)
    return
  }
  newParentKind = kind
  newParentSlug = slug

  try {
    if (isPlanning.value) {
      await plan(relocationSteps(
        action.value,
        'item',
        slugs.value,
        { kind: newParentKind!, slug: newParentSlug! },
        { stampArrivalDate: offersArrivalDate.value && setArrivalDate.value }
      ))
      isOpen.value = false
      emit('done')
      return
    }

    const result = await locateItemsAsync({
      action: action.value,
      itemSlug: slugs.value,
      newParentSlug: newParentSlug!,
      newParentKind: newParentKind!,
      ...(offersArrivalDate.value && setArrivalDate.value && { arrivalDate: arrivalDate.value })
      // position omitted: batches auto-place into the first free slots.
    })

    if (result) {
      isOpen.value = false
      emit('done')
    }
  }
  catch {
    // The mutation surfaces the failure via a toast; keep the dialog open.
  }
}
</script>

<template>
  <NDialog
    :open="isOpen"
    :una="{ dialogContent: '!w-[90vw] !max-w-[42rem]' }"
    @update:open="onDialogOpenChange"
  >
    <template #header>
      <DialogHeading
        :title="isPlanning ? `Plan ${verb.toLowerCase()}` : `${verb} item${count === 1 ? '' : 's'}`"
        :description="isPlanning
          ? `Pick where the ${unplacedAdjective} item${count === 1 ? '' : 's'} will be stored.`
          : `Store the ${unplacedAdjective} item${count === 1 ? '' : 's'} by selecting a destination.`"
        icon="i-lucide-map-pin"
      />
    </template>
    <template #trigger>
      <NButton
        :label="`${isPlanning ? `Plan ${verb.toLowerCase()}` : verb}${count === 1 ? '' : ` (${count})`}`"
        size="sm"
        :btn="lead ? 'solid-success' : 'soft-success hover:outline-success'"
        leading="i-lucide-map-pin"
      />
    </template>

    <div class="p-4 space-y-4">
      <p
        v-if="isPlanning"
        class="text-muted text-sm"
      >
        Planning to store <span class="font-semibold">{{ count }}</span> {{ unplacedAdjective }} item{{ count === 1 ? '' : 's' }}.
        The steps are added to your task; nothing is changed yet.
      </p>
      <p
        v-else
        class="text-muted text-sm"
      >
        Storing <span class="font-semibold">{{ count }}</span> {{ unplacedAdjective }} item{{ count === 1 ? '' : 's' }} and making
        {{ count === 1 ? 'it' : 'them' }} <span class="font-semibold">available</span>.
      </p>

      <NAlert
        v-if="!isLoadingTargets && targetOptions.length === 0"
        alert="border-warning"
        title="No destination available"
        description="No single equipment or item has enough free slots."
        icon="i-lucide-package-x"
      />

      <NFormField
        v-else-if="!isLoadingTargets"
        name="targetParent"
        label="Destination location"
        :una="{ formLabel: FORM_LABEL_STYLE }"
      >
        <NSelect
          class="w-full"
          :model-value="selectedTarget"
          :items="targetOptions"
          by="value"
          @update:model-value="onTargetUpdate"
        />
      </NFormField>

      <NAlert
        v-else
        alert="border-gray"
        title="Loading destinations..."
        description="Fetching locations that can accept the selected items."
        icon="i-lucide-loader-2"
      />

      <div
        v-if="offersArrivalDate"
        class="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <NFormField
          name="setArrivalDate"
          label="Arrival date"
          :una="{ formLabel: FORM_LABEL_STYLE }"
        >
          <NCheckbox
            v-model="setArrivalDate"
            :label="isPlanning ? 'Set arrival date to the day the placement is recorded' : 'Set arrival date'"
          />
        </NFormField>
        <NInput
          v-if="!isPlanning"
          v-model="arrivalDate"
          type="date"
          class="sm:w-48"
          :disabled="!setArrivalDate"
        />
      </div>
    </div>

    <template #footer>
      <div class="flex flex-col flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
        <NDialogClose>
          <NButton
            label="Cancel"
            btn="soft-gray hover:outline-gray"
            leading="i-lucide-x"
          />
        </NDialogClose>
        <NButton
          :label="isPlanning ? `Add ${count} step${count === 1 ? '' : 's'}` : `Place ${count} item${count === 1 ? '' : 's'}`"
          btn="soft-success hover:outline-success"
          trailing="i-lucide-map-pin"
          :disabled="isLocateDisabled"
          :loading="isLoading || isAddingSteps"
          @click="handleLocate"
        />
      </div>
    </template>
  </NDialog>
</template>
