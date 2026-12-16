<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { ProjectLinkEntityKind } from '~~/schemas/inventory/projectLinks'
import type { SerializedEntityRef } from '~~/types/inventory'
import type { ProjectPickerSelection } from '~/components/project/ProjectPicker.vue'
import { projectBookmarksQuery } from '~/utils/queries/projects'
import { linkEntitiesToProject as useLinkMutation } from '~/utils/mutations/inventory/projectLinks'

export interface LinkableEntity {
  entityKind: ProjectLinkEntityKind
  slug: string
  name: string
  projectRefs: SerializedEntityRef[] | null
}

const props = defineProps<{
  entities: LinkableEntity[]
}>()

const emit = defineEmits<{ done: [] }>()

// Anchored to the top instead of centered, so a height change never moves the tab bar.
const DIALOG_CONTENT_STYLE = 'top-[8vh] translate-y-0 max-h-[84vh] overflow-y-auto sm:max-w-2xl'

// Declared first so the search query stays idle until the dialog is opened.
const isOpen = ref(false)
// Loaded with the page, so the picker opens on the right tab instead of flipping to Bookmarks.
useQuery(projectBookmarksQuery)
const selected = ref<ProjectPickerSelection | null>(null)
const selectedProjectId = computed(() => selected.value?.projectId ?? null)

const { linkEntitiesToProject, isLoading: isLinking } = useLinkMutation()

const count = computed(() => props.entities.length)
// Marking projects as linked only makes sense for a single entity.
const linkedIds = computed(() => count.value === 1 ? (props.entities[0]?.projectRefs ?? []).map(ref => ref.slug) : [])

const alreadyLinked = computed(() => selectedProjectId.value
  ? props.entities.filter(entity => entity.projectRefs?.some(ref => ref.slug === selectedProjectId.value)).length
  : 0)
const toLink = computed(() => count.value - alreadyLinked.value)

async function handleLink() {
  if (!selectedProjectId.value) return
  try {
    await linkEntitiesToProject({
      projectId: selectedProjectId.value,
      entities: props.entities.map(({ entityKind, slug }) => ({ entityKind, slug }))
    })
    isOpen.value = false
    emit('done')
  }
  catch {
    // The mutation surfaces the failure via a toast; keep the dialog open.
  }
}

// The picker clears its search once it is disabled by the closing dialog.
function onDialogOpenChange(open: boolean) {
  isOpen.value = open
  if (!open) selected.value = null
}
</script>

<template>
  <TaskPlanningLock
    v-slot="{ locked }"
  >
    <NDialog
      :open="isOpen"
      :_dialog-content="{ class: DIALOG_CONTENT_STYLE }"
      @update:open="onDialogOpenChange"
    >
      <template #header>
        <DialogHeading
          title="Link to project"
          description="Associate the selected items and containers with a project from the projects database."
          icon="i-lucide-link"
        />
      </template>
      <template #trigger>
        <NButton
          :label="count === 1 ? 'Link to Project' : `Link to Project (${count})`"
          size="sm"
          btn="soft-primary hover:outline-primary"
          leading="i-lucide-folder-kanban"
          :disabled="locked"
        />
      </template>

      <div class="p-4 space-y-4">
        <ProjectPicker
          v-model="selected"
          :enabled="isOpen"
          :linked-ids="linkedIds"
        />

        <p
          v-if="selectedProjectId"
          class="text-sm text-muted"
        >
          <span class="font-semibold">{{ toLink }}</span>
          {{ toLink === 1 ? 'entity' : 'entities' }} will be linked to
          <span class="font-semibold">{{ selectedProjectId }}</span>{{ alreadyLinked > 0 ? `; ${alreadyLinked} already linked.` : '.' }}
        </p>
      </div>

      <template #footer>
        <div class="flex flex-col flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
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
            :loading="isLinking"
            :disabled="!selectedProjectId || toLink === 0"
            @click="handleLink"
          />
        </div>
      </template>
    </NDialog>
  </TaskPlanningLock>
</template>
