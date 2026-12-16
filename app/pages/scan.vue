<script setup lang="ts">
import type { OpenPlan } from '~/components/scan/ScanPlans.vue'

/*
 * Barcode scanner page.
 * ********************
 *
 * Built for the lab bench: a phone or tablet paired with a keyboard-wedge scanner, or
 * the device camera. Large touch targets, one column, little else.
 *
 *   - Info     scan one code, see the essentials of that entity.
 *   - Actions  scan a basket of codes, review, approve once.
 *   - Plans    the user's activated task work: tick what was done, then record.
 *
 * The basket lives here rather than in its tab: tab panels unmount when hidden, and
 * a quick look at the Info tab must not throw away a half-scanned rack.
 */

const { loggedIn } = useUserSession()

watch(loggedIn, () => {
  if (!loggedIn.value) {
    navigateTo('/')
  }
}, { immediate: true })

const TRIGGER_CLASS = 'min-h-14 text-base sm:text-lg'

const tabs = ref([
  {
    value: 'info',
    name: 'Info',
    _tabsTrigger: { leading: 'i-lucide-info', class: TRIGGER_CLASS }
  },
  {
    value: 'actions',
    name: 'Actions',
    _tabsTrigger: { leading: 'i-lucide-shopping-basket', class: TRIGGER_CLASS }
  },
  {
    value: 'plans',
    name: 'Plans',
    _tabsTrigger: { leading: 'i-lucide-calendar-clock', class: TRIGGER_CLASS }
  }
])

const basket = useScanBasket()
const { session, isPlanning } = usePlanningSession()

/* The last code scanned on the Info tab; kept here so it survives a tab switch. */
const lastInfoCode = ref<string | null>(null)

/* The task opened on the Plans tab, kept for the same reason. */
const openPlan = ref<OpenPlan | null>(null)
</script>

<template>
  <div class="container mx-auto max-w-3xl px-4 md:px-6 h-full pb-4">
    <NToaster />
    <LogoFirn class="h-12 sm:h-16 w-auto mt-2 mb-0 mx-auto" />
    <h4 class="text-primary-700 dark:text-muted text-lg capitalize text-center mb-4 sm:mb-8">
      Barcode-Scanner for existing items
    </h4>

    <ClientOnly>
      <NAlert
        v-if="isPlanning && session"
        alert="soft-warning"
        icon="i-lucide-clipboard-pen"
        class="mb-4 text-xl"
        :title="`You are planning “${session.title}”.`"
        description="Scans here are always applied immediately; nothing on this page is planned."
      />
    </ClientOnly>

    <NTabs
      :items="tabs"
      default-value="info"
      :_tabs-list="{
        class: 'grid grid-cols-3 w-full h-auto border-b border-primary bg-primary-50 dark:bg-primary/10'
      }"
      :_tabs-content="{
        class: 'py-4 sm:py-8 mx-auto w-full'
      }"
    >
      <template #content="{ item }">
        <div
          v-if="item.value === 'info'"
          class="space-y-5"
        >
          <BarcodeInventoryScanner
            large
            clear-on-scan
            placeholder="Scan one barcode"
            @scanned="lastInfoCode = $event"
            @cleared="$event && (lastInfoCode = null)"
          />
          <ScanEntityInfo
            v-if="lastInfoCode"
            :code="lastInfoCode"
          />
          <div
            v-else
            class="flex flex-col items-center gap-2 rounded-lg border border-dashed border-gray-300 dark:border-gray-700 p-8 text-center text-muted"
          >
            <NIcon
              name="i-lucide-scan-barcode"
              class="text-4xl"
            />
            <p class="font-medium">
              Scan a barcode
            </p>
            <p class="text-sm">
              to see detailed information about the scanned item.
            </p>
          </div>
        </div>

        <ScanBasket
          v-else-if="item.value === 'actions'"
          :basket="basket"
        />

        <ScanPlans
          v-else-if="item.value === 'plans'"
          v-model:opened="openPlan"
        />
      </template>
    </NTabs>
    <div class="flex justify-center mt-2 mb-0 gap-4">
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
      <ButtonUserLogoff
        size="lg"
      />
      <NTooltip
        tooltip="primary"
        trigger="hover"
        placement="top"
        content="Go to registration"
      >
        <NButton
          btn="solid-gray hover:outline-primary"
          size="lg"
          label="New items"
          leading="i-lucide-package-plus"
          to="/register"
        />
      </NTooltip>
    </div>
  </div>
</template>
