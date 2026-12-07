<script setup lang="ts">
import { NuxtLink } from '#components'
import { isProjectActive, projectPiLabel } from '~/utils/projects/name'

/*
 * A linked project as a square tile: the year/sequence circles from ProjectRefCard on top, the PI
 * below and the LIMS id at the bottom. Removable tiles emit `remove` on click and turn red on
 * hover; otherwise the tile links to the project page.
 */
const props = withDefaults(defineProps<{
  project: { projectId: string, projectName: string | null, status?: string | null }
  removable?: boolean
  disabled?: boolean
}>(), {
  removable: false,
  disabled: false
})

const emit = defineEmits<{
  remove: []
}>()

const isActive = computed(() => isProjectActive(props.project.status))
const piLabel = computed(() => projectPiLabel(props.project.projectName))

// Fixed square: shrink-0 and the min/max bounds keep every tile the same size whatever the content.
const TILE_STYLE = 'group relative flex flex-col items-center justify-center gap-2 size-32 min-w-32 max-w-32 shrink-0 overflow-hidden p-3 rounded-lg border bg-gradient-to-br shadow-md text-center transition-all duration-150 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none'
const toneStyle = computed(() => {
  const base = isActive.value
    ? 'border-primary-200 from-white to-primary-50 dark:border-primary-900 dark:from-gray-900 dark:to-primary-950/60'
    : 'border-gray-200 from-white to-gray-100 dark:border-gray-800 dark:from-gray-900 dark:to-gray-800/60'
  return props.removable
    ? [base, 'enabled:hover:shadow-lg enabled:hover:-translate-y-0.5 enabled:hover:border-error-300 enabled:hover:to-error-50 dark:enabled:hover:border-error-800 dark:enabled:hover:to-error-950/50']
    : [base, 'hover:shadow-lg hover:-translate-y-0.5 hover:border-primary-400 dark:hover:border-primary-700']
})
</script>

<template>
  <component
    :is="removable ? 'button' : NuxtLink"
    :type="removable ? 'button' : undefined"
    :to="removable ? undefined : `/projects/details/${project.projectId}`"
    :disabled="removable ? disabled : undefined"
    :class="[TILE_STYLE, toneStyle]"
    :title="project.projectName ?? project.projectId"
    :aria-label="removable ? `Remove ${project.projectId}` : `View ${project.projectId}`"
    @click="removable && emit('remove')"
  >
    <NIcon
      v-if="removable"
      name="i-lucide-x"
      class="absolute top-1.5 right-1.5 size-4 text-muted opacity-0 transition-opacity group-hover:opacity-100 group-hover:text-error group-focus-visible:opacity-100"
    />
    <ProjectNumberCircles
      :project-name="project.projectName"
      :status="project.status"
      size="sm"
    />
    <span
      v-if="piLabel"
      class="w-full truncate text-sm font-semibold tracking-tight"
    >
      {{ piLabel }}
    </span>
    <span class="w-full truncate text-xs text-muted">
      {{ project.projectId }}
    </span>
  </component>
</template>
