<script setup lang="ts">
import { CONTAINER_CLASSIFICATION_OPTIONS, resolveClassificationFromSelect } from '~/utils/inventory/container'
import { ITEM_TYPE_OPTIONS, resolveItemTypeFromSelect } from '~/utils/inventory/item'
import { TEMPERATURE_CATEGORY_OPTIONS, resolveTemperatureCategoryFromSelect } from '~/utils/inventory/temperature'

/*
 * Lab registration.
 * ****************
 *
 * Built for the bench like the scanner page: scan the labels already stuck on new items, answer
 * two or three questions, say where they go. The labels are the items, so the number of scans is the
 * batch size. A plate label (P12345P1) presets the item type, classification (Sample) and temperature (deep freezer), and links the project. Everything
 * optional (quantities, dates, notes) belongs to the desk form at /inventory/items/add.
 *
 * Items are registered right away, also while a task is being planned.
 */

const { loggedIn } = useUserSession()

watch(loggedIn, () => {
  if (!loggedIn.value) navigateTo('/')
}, { immediate: true })

const { session, isPlanning } = usePlanningSession()
const registration = useLabRegistration()
const {
  rows, category, classification, temperatureCategory, project, target, notReceived, position,
  created, count, duplicateBarcodes, canSubmit, isSubmitting
} = registration

/*
 * Two explicit steps. While scanning, the label scanner is the only input on the page, so it keeps
 * the focus; the questions and the destination scanner only appear after "Done scanning".
 */
const step = ref<'scan' | 'details'>('scan')

watch(created, (value) => {
  if (!value) step.value = 'scan'
})

watch(count, (value) => {
  if (value === 0) step.value = 'scan'
})

const ANY = 'any'
const classificationOptions = [{ value: ANY, label: 'Any / unknown' }, ...CONTAINER_CLASSIFICATION_OPTIONS]
// A numeric temperature is a desk-form detail.
const temperatureOptions = [{ value: ANY, label: 'Any / unknown' }, ...TEMPERATURE_CATEGORY_OPTIONS.filter(option => option.value !== 'other')]

function onCategoryUpdate(value: unknown) {
  category.value = resolveItemTypeFromSelect(value)
  registration.setTarget(null)
}

function onClassificationUpdate(value: unknown) {
  classification.value = resolveClassificationFromSelect(value) ?? undefined
  registration.setTarget(null)
}

function onTemperatureUpdate(value: unknown) {
  temperatureCategory.value = resolveTemperatureCategoryFromSelect(value) ?? undefined
  registration.setTarget(null)
}
</script>

<template>
  <div class="container mx-auto max-w-3xl px-4 md:px-6 h-full pb-4">
    <NToaster />
    <LogoFirn class="h-12 sm:h-16 w-auto mt-2 mb-0 mx-auto" />
    <h4 class="text-primary-700 dark:text-muted text-lg capitalize text-center mb-4 sm:mb-8">
      Register new items by scanning
    </h4>

    <ClientOnly>
      <NAlert
        v-if="isPlanning && session"
        alert="soft-warning"
        icon="i-lucide-clipboard-pen"
        class="mb-4 text-xl"
        :title="`You are planning “${session.title}”.`"
        description="Items registered here are created immediately; nothing on this page is planned."
      />
    </ClientOnly>

    <NCard
      v-if="created"
      card="outline-gray"
      class="h-full flex flex-col bg-background shadow-sm"
      :class="[UI_ACCENT_TOP, UI_HEAD_WASH]"
      :_card-content="{ class: 'flex flex-1 flex-col min-h-0' }"
    >
      <template #header>
        <CardHeading
          :title="`${created.items.length} ${created.items.length === 1 ? 'item' : 'items'} registered`"
          icon="i-lucide-shelving-unit"
          :description="created.items[0]?.parentRef ? `Store in ${created.items[0].parentRef.name}.` : 'Registered as awaiting placement.'"
          as="h2"
          size="md"
        />
      </template>
      <NAlert
        v-if="created.scattered"
        alert="border-warning"
        title="Items are not side by side"
        description="No contiguous run of free slots was available, so the next free slots were used."
        icon="i-lucide-triangle-alert"
      />
      <ul class="divide-y divide-gray-200 dark:divide-gray-800">
        <li
          v-for="item in created.items"
          :key="item.slug"
          class="flex items-center justify-between gap-4 py-4"
        >
          <span class="font-medium text-xl">{{ item.name }}</span>
          <span class="font-bold text-xl text-primary-500">{{ item.position ? `Slot ${item.position.label}` : '' }}</span>
        </li>
      </ul>
      <NButton
        btn="solid-primary"
        size="lg"
        class="w-full min-h-14 text-lg mt-8"
        leading="i-lucide-scan-barcode"
        label="Register more"
        @click="registration.reset()"
      />
    </NCard>

    <div
      v-else
      class="space-y-6"
    >
      <section class="space-y-3">
        <PageSectionHeading
          :title="step === 'scan' ? 'Please scan the barcodes of the items to register' : 'Items to register'"
          variant="section"
          icon="i-lucide-package-plus"
          class="mt-8 mb-4"
        />
        <BarcodeInventoryScanner
          v-if="step === 'scan'"
          large
          continuous
          clear-on-scan
          placeholder="Scan the next label"
          @scanned="registration.addLabel"
        />
        <div
          v-if="count === 0"
          class="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-300 dark:border-gray-700 p-8 text-center text-muted"
        >
          <NIcon
            name="i-lucide-scan-barcode"
            class="text-4xl"
          />
          <p class="font-medium">
            Scan the labels on the new items
          </p>
          <p class="text-sm">
            One scan per item. Plate labels such as P12345P1 are auto-detected as such.
          </p>
        </div>
        <ul
          v-else-if="step === 'scan'"
          class="divide-y divide-gray-200 dark:divide-gray-800 rounded-lg border border-base"
        >
          <li
            v-for="(row, index) in rows"
            :key="row.barcode"
            class="flex items-center justify-between gap-3 px-4 min-h-12"
          >
            <span class="font-medium text-xl truncate">{{ row.name }}</span>
            <span
              v-if="duplicateBarcodes.has(row.barcode.trim().toLowerCase())"
              class="text-xs text-error"
            >Used more than once</span>
            <NButton
              btn="ghost-gray"
              icon
              leading="i-lucide-x"
              :aria-label="`Remove ${row.name}`"
              @click="registration.removeRow(index)"
            />
          </li>
        </ul>
        <p
          v-if="count > 0 && step === 'scan'"
          class="text-sm text-muted"
        >
          {{ count }} {{ count === 1 ? 'item' : 'items' }} to register
        </p>
        <NButton
          v-if="count > 0 && step === 'scan'"
          btn="solid-success"
          size="lg"
          class="w-full min-h-14 text-lg"
          trailing="i-lucide-arrow-right"
          :label="`Done scanning (${count} ${count === 1 ? 'item' : 'items'})`"
          :disabled="duplicateBarcodes.size > 0 || project.status === 'loading'"
          @click="step = 'details'"
        />
        <div
          v-else-if="count > 0"
          class="flex items-center justify-between gap-3 rounded-lg border border-base px-4 py-3"
        >
          <span class="font-medium">
            {{ count }} {{ count === 1 ? 'item' : 'items' }} scanned
          </span>
          <NButton
            btn="soft-gray"
            size="lg"
            leading="i-lucide-scan-barcode"
            label="Scan more"
            @click="step = 'scan'"
          />
        </div>
        <div
          v-if="project.status !== 'none'"
          class="flex items-center gap-2 rounded-lg bg-primary-50 dark:bg-primary/10 px-4 py-3"
        >
          <NIcon
            :name="project.status === 'found' ? 'i-lucide-link' : project.status === 'loading' ? 'i-lucide-loader-2' : 'i-lucide-triangle-alert'"
            class="text-xl shrink-0"
          />
          <span
            v-if="project.status === 'found'"
            class="font-medium"
          >Linked to {{ project.projectId }} · {{ project.name }}</span>
          <span v-else-if="project.status === 'loading'">Looking up {{ project.projectId }}...</span>
          <span v-else-if="project.status === 'missing'">{{ project.projectId }} is not a known project; the items will not be linked.</span>
          <span v-else>The projects could not be reached; the items will not be linked.</span>
          <NButton
            v-if="project.status === 'unavailable'"
            btn="soft-gray"
            size="sm"
            class="ml-auto"
            label="Retry"
            @click="registration.loadProject(project.projectId)"
          />
        </div>
      </section>

      <section
        v-if="count > 0 && step === 'details'"
        class="space-y-3"
      >
        <PageSectionHeading
          title="What are you registering?"
          variant="section"
          icon="i-lucide-package-question-mark"
          class="mt-8 mb-4"
        />
        <NFormGroup label="Item type">
          <NSelect
            :model-value="category ?? undefined"
            :items="ITEM_TYPE_OPTIONS"
            by="value"
            placeholder="Choose the item type"
            :_select-trigger="{ class: 'min-h-14 text-lg' }"
            @update:model-value="onCategoryUpdate"
          />
        </NFormGroup>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <NFormGroup label="Classification">
            <NSelect
              :model-value="classification ?? ANY"
              :items="classificationOptions"
              by="value"
              :_select-trigger="{ class: 'min-h-14 text-lg' }"
              @update:model-value="onClassificationUpdate"
            />
          </NFormGroup>
          <NFormGroup label="Temperature">
            <NSelect
              :model-value="temperatureCategory ?? ANY"
              :items="temperatureOptions"
              by="value"
              :_select-trigger="{ class: 'min-h-14 text-lg' }"
              @update:model-value="onTemperatureUpdate"
            />
          </NFormGroup>
        </div>
      </section>

      <section
        v-if="count > 0 && step === 'details' && category"
        class="space-y-3"
      >
        <PageSectionHeading
          title="Where would you like to store the items?"
          variant="section"
          icon="i-lucide-refrigerator"
          class="mt-8 mb-4"
        />
        <InventoryItemRegistration
          v-model:target="target"
          v-model:position="position"
          v-model:not-received="notReceived"
          :category="category"
          :count="count"
          :classification="classification"
          :temperature-category="temperatureCategory"
        />
      </section>

      <NButton
        v-if="count > 0 && step === 'details'"
        btn="solid-primary"
        size="lg"
        class="w-full min-h-14 text-lg"
        leading="i-lucide-package-plus"
        :label="`Register ${count} ${count === 1 ? 'item' : 'items'}`"
        :disabled="!canSubmit"
        :loading="isSubmitting"
        @click="registration.submit()"
      />
    </div>

    <div class="flex justify-center mt-4 mb-0 gap-4">
      <NTooltip
        tooltip="primary"
        trigger="hover"
        placement="top"
        content="Return to inventory"
      >
        <NButton
          btn="solid-gray hover:outline-primary"
          size="lg"
          icon
          leading="i-lucide-arrow-left"
          to="../inventory"
        />
      </NTooltip>
      <ButtonUserLogoff size="lg" />
      <NTooltip
        tooltip="primary"
        trigger="hover"
        placement="top"
        content="Handle already existing items by scanning them"
      >
        <NButton
          btn="solid-gray hover:outline-primary"
          size="lg"
          label="Handle existing"
          leading="i-lucide-scan-barcode"
          to="/scan"
        />
      </NTooltip>
    </div>
  </div>
</template>
