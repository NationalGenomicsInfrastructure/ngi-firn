<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import type { DisplayTask } from '~~/types/productivity'
import type { ProjectPickerSelection } from '~/components/project/ProjectPicker.vue'
import { taskProjectsQuery } from '~/utils/queries/tasks/tasks'
import { linkTaskProject, unlinkTaskProject } from '~/utils/mutations/tasks/tasks'

const props = defineProps<{
  task: DisplayTask
}>()

const linkedIds = computed(() => (props.task.projectRefs ?? []).map(ref => ref.slug))

const { state: projectState, asyncStatus: projectStatus } = useQuery(() => ({
  ...taskProjectsQuery(props.task.slug),
  enabled: linkedIds.value.length > 0
}))
// Filter by the task's current refs: the query is disabled once the last link is removed and would keep showing stale cards.
const projects = computed(() => {
  if (projectState.value.status !== 'success') return []
  const linked = new Set(linkedIds.value)
  return projectState.value.data.filter(project => linked.has(project.projectId))
})

// The projects DB may be unreachable or no longer know a project; such links are still listed by name.
// While refetching (e.g. right after linking), a new link is not missing, only not loaded yet.
const unresolved = computed(() => {
  if (projectState.value.status !== 'success' || projectStatus.value === 'loading') return []
  const resolved = new Set(projectState.value.data.map(project => project.projectId))
  return (props.task.projectRefs ?? []).filter(ref => !resolved.has(ref.slug))
})

/* Offered by the server (task.actions.edit); otherwise the controls stay visible but disabled. */
const canEdit = computed(() => !!props.task.actions.edit)

const { mutateAsync: linkAsync, isLoading: isLinking } = linkTaskProject()
const { mutateAsync: unlinkAsync, isLoading: isUnlinking } = unlinkTaskProject()

function link(project: ProjectPickerSelection) {
  return linkAsync({ taskSlug: props.task.slug, projectId: project.projectId })
}

function unlink(projectId: string) {
  // The mutation reports failures itself.
  unlinkAsync({ taskSlug: props.task.slug, projectId }).catch(() => {})
}
</script>

<template>
  <div class="space-y-6">
    <CardTask
      :task="task"
      :show-projects="false"
    />

    <NCard
      card="outline-gray"
    >
      <template #header>
        <CardHeading
          title="Project information"
          icon="i-lucide-folder"
          description="Projects associated with this task."
        />
      </template>
      <div class="space-y-3">
        <p
          v-if="!linkedIds.length"
          class="text-sm text-muted"
        >
          Not linked to any project.
        </p>
        <NAlert
          v-else-if="projectState.status === 'error'"
          alert="border-error"
          title="Could not load the projects"
          :description="projectState.error.message || 'Something went wrong. Please try again.'"
          icon="i-lucide-alert-circle"
        />
        <ProjectRefCard
          v-for="project in projects"
          :key="project.projectId"
          :project="project"
          :unlinking="isUnlinking"
          :unlink-disabled="!canEdit"
          :lock-while-planning="false"
          @unlink="unlink(project.projectId)"
        />
        <div
          v-for="ref in unresolved"
          :key="ref.slug"
          class="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/30 p-3 text-sm"
        >
          <span>
            <span class="font-semibold">{{ ref.name }}</span>
            <span class="text-muted"> ({{ ref.slug }}) · details unavailable</span>
          </span>
          <NButton
            size="sm"
            btn="soft-error hover:outline-error"
            leading="i-lucide-unlink"
            label="Unlink"
            :loading="isUnlinking"
            :disabled="!canEdit"
            @click="unlink(ref.slug)"
          />
        </div>
      </div>
      <NSeparator />
      <div class="flex justify-end">
        <DialogTaskLinkProject
          :action="link"
          :linked-project-ids="linkedIds"
          :disabled="!canEdit"
          :loading="isLinking"
        />
      </div>
    </NCard>
  </div>
</template>
