<script setup lang="ts">
import type { Quicklink } from '~~/schemas/dashboard'
import type { DisplayDashboardWidget, DisplayLandingPage } from '~~/types/dashboard'
import { updateLandingPage } from '~/utils/mutations/dashboard'

definePageMeta({
  layout: 'private'
})

const { state } = useMyLandingPage()
const { saveLandingPage, isLoading: isSaving } = updateLandingPage()

/* The unsaved settings; null while nothing has been changed. */
const draft = ref<DisplayLandingPage | null>(null)

const widgets = computed(() => (draft.value ?? state.value.data)?.widgets ?? [])
const quicklinks = computed(() => (draft.value ?? state.value.data)?.quicklinks ?? [])

const quicklinksHidden = computed(() => widgets.value.some(widget => widget.id === 'quicklinks' && !widget.visible))

function change(changes: Partial<DisplayLandingPage>) {
  draft.value = { widgets: widgets.value, quicklinks: quicklinks.value, ...changes }
}

function setVisible(index: number, visible: boolean) {
  change({ widgets: widgets.value.map((widget, i) => i === index ? { ...widget, visible } : widget) })
}

function move(index: number, offset: -1 | 1) {
  const reordered: DisplayDashboardWidget[] = [...widgets.value]
  const [moved] = reordered.splice(index, 1)
  if (!moved) return
  reordered.splice(index + offset, 0, moved)
  change({ widgets: reordered })
}

function setQuicklinks(next: Quicklink[]) {
  change({ quicklinks: next })
}

async function save() {
  try {
    await saveLandingPage({
      widgets: widgets.value.map(({ id, visible }) => ({ id, visible })),
      quicklinks: quicklinks.value
    })
    draft.value = null
  }
  catch {
    // The mutation reports the error; the draft stays for another attempt.
  }
}
</script>

<template>
  <main class="mx-auto max-w-3xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Landing page"
      description="Customize your start page and select which widgets to display."
    />

    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load your settings"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <NSkeleton
      v-else-if="!state.data"
      class="h-64 w-full"
    />
    <template v-else>
      <PageSectionHeading
        variant="section"
        title="Widgets"
        class="mt-8 mb-4"
      />
      <ol class="space-y-2">
        <li
          v-for="(widget, index) in widgets"
          :key="widget.id"
          class="flex items-center gap-4 rounded-md border border-muted p-3"
        >
          <NSwitch
            :model-value="widget.visible"
            :disabled="isSaving"
            :aria-label="`Show ${widget.title}`"
            @update:model-value="(visible: boolean) => setVisible(index, visible)"
          />
          <div class="min-w-0 flex-1">
            <p class="font-semibold">
              {{ widget.title }}
            </p>
            <p class="text-sm text-muted">
              {{ widget.description }}
            </p>
          </div>
          <div class="flex gap-1">
            <NButton
              icon
              btn="soft-gray hover:outline-gray"
              label="i-lucide-arrow-up"
              :aria-label="`Move ${widget.title} up`"
              :disabled="isSaving || index === 0"
              @click="move(index, -1)"
            />
            <NButton
              icon
              btn="soft-gray hover:outline-gray"
              label="i-lucide-arrow-down"
              :aria-label="`Move ${widget.title} down`"
              :disabled="isSaving || index === widgets.length - 1"
              @click="move(index, 1)"
            />
          </div>
        </li>
      </ol>

      <PageSectionHeading
        variant="section"
        title="Quicklinks"
        class="mt-8 mb-4"
      />
      <p
        v-if="quicklinksHidden && quicklinks.length"
        class="mb-3 text-sm text-muted"
      >
        Switch on the Quicklinks widget above to see these on your start page.
      </p>
      <DashboardQuicklinkEditor
        :quicklinks="quicklinks"
        :disabled="isSaving"
        @update:quicklinks="setQuicklinks"
      />

      <div class="sticky bottom-0 mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-muted bg-base py-3">
        <p
          v-if="draft"
          class="mr-auto text-sm text-muted"
        >
          You have unsaved changes.
        </p>
        <NButton
          btn="ghost-gray"
          label="Discard changes"
          :disabled="!draft || isSaving"
          @click="draft = null"
        />
        <NButton
          btn="solid-primary"
          leading="i-lucide-save"
          label="Save"
          :disabled="!draft"
          :loading="isSaving"
          @click="save"
        />
      </div>
    </template>
  </main>
</template>
