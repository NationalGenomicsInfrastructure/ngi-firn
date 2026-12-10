<script setup lang="ts">
import type { DisplayDashboardWidget } from '~~/types/dashboard'
import { updateLandingPage } from '~/utils/mutations/dashboard'

definePageMeta({
  layout: 'private'
})

const { state } = useMyLandingPage()
const { saveLandingPage, isLoading: isSaving } = updateLandingPage()

/* The unsaved arrangement; null while nothing has been changed. */
const draft = ref<DisplayDashboardWidget[] | null>(null)

const widgets = computed(() => draft.value ?? state.value.data?.widgets ?? [])

function setVisible(index: number, visible: boolean) {
  draft.value = widgets.value.map((widget, i) => i === index ? { ...widget, visible } : widget)
}

function move(index: number, offset: -1 | 1) {
  const reordered = [...widgets.value]
  const [moved] = reordered.splice(index, 1)
  if (!moved) return
  reordered.splice(index + offset, 0, moved)
  draft.value = reordered
}

async function save() {
  try {
    await saveLandingPage({ widgets: widgets.value.map(({ id, visible }) => ({ id, visible })) })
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
      description="Choose what your start page shows, and in which order."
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

      <div class="mt-4 flex flex-wrap justify-end gap-2">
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
