<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { ProjectPickerSelection } from '~/components/project/ProjectPicker.vue'
import { projectBookmarksQuery } from '~/utils/queries/projects'

/*
 * Pick a project to link to a task. What linking means is up to the caller (`action`): the task
 * page links right away, the creation stepper only collects the choice. The dialog closes when the
 * action succeeds and stays open (with the choice) when it throws.
 *
 * Unlike DialogLinkProject it is not locked while planning: a task's project links are bookkeeping
 * on the task, not an inventory action.
 */
const props = withDefaults(defineProps<{
  action: (project: ProjectPickerSelection) => unknown
  /* LIMS ids of the projects linked already; they cannot be picked again. */
  linkedProjectIds?: string[]
  disabled?: boolean
  loading?: boolean
}>(), {
  linkedProjectIds: () => [],
  disabled: false,
  loading: false
})

// Anchored to the top instead of centered, so a height change never moves the tab bar.
const DIALOG_CONTENT_STYLE = 'top-[8vh] translate-y-0 max-h-[84vh] overflow-y-auto sm:max-w-2xl'

const isOpen = ref(false)
// Loaded with the page, so the picker opens on the right tab instead of flipping to Bookmarks.
useQuery(projectBookmarksQuery)
const selected = ref<ProjectPickerSelection | null>(null)

const isLinked = computed(() => !!selected.value && props.linkedProjectIds.includes(selected.value.projectId))

function onOpenChange(open: boolean) {
  isOpen.value = open
  if (!open) selected.value = null
}

async function link() {
  if (!selected.value || isLinked.value) return
  try {
    await props.action(selected.value)
    onOpenChange(false)
  }
  catch {
    // The caller has already reported the reason. Keep the dialog and the choice for another try.
  }
}
</script>

<template>
  <NDialog
    :open="isOpen"
    :_dialog-content="{ class: DIALOG_CONTENT_STYLE }"
    @update:open="onOpenChange"
  >
    <template #header>
      <DialogHeading
        title="Link to project"
        description="Associate this task with a project from the projects database."
        icon="i-lucide-link"
      />
    </template>
    <template #trigger>
      <NButton
        label="Link to Project"
        size="sm"
        btn="soft-primary hover:outline-primary"
        leading="i-lucide-folder-kanban"
        :disabled="disabled"
      />
    </template>

    <div class="p-4 space-y-4">
      <ProjectPicker
        v-model="selected"
        :enabled="isOpen"
        :linked-ids="linkedProjectIds"
      />
      <p
        v-if="selected"
        class="text-sm text-muted"
      >
        <template v-if="isLinked">
          <span class="font-semibold">{{ selected.projectId }}</span> is linked already.
        </template>
        <template v-else>
          The task will be linked to <span class="font-semibold">{{ selected.projectId }}</span>.
        </template>
      </p>
    </div>

    <template #footer>
      <div class="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
        <NDialogClose>
          <NButton
            label="Close"
            btn="soft-gray hover:outline-gray"
            leading="i-lucide-x"
          />
        </NDialogClose>
        <NButton
          label="Link to project"
          btn="soft-primary hover:outline-primary"
          leading="i-lucide-link"
          :loading="loading"
          :disabled="!selected || isLinked"
          @click="link"
        />
      </div>
    </template>
  </NDialog>
</template>
