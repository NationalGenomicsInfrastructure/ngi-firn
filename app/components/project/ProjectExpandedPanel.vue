<script setup lang="ts">
import type { ProjectSummaryListItemSchema } from '~~/schemas/projects'

/*
 * Body of an expanded row in the project table: the project's identity on top, its facts grouped
 * into Project, People and Dates, and the link to the details page. The dates arrive formatted,
 * because the table decides how they are written.
 */
const props = defineProps<{
  project: ProjectSummaryListItemSchema & {
    open_dateFormatted: string
    close_dateFormatted: string
    modification_timeFormatted: string
    projectNameFragments: string[]
  }
}>()

const title = computed(() =>
  props.project.projectNameFragments.slice(0, 2).filter(Boolean).join('. ') || props.project.project_id
)

const summary = computed(() => [
  props.project.project_id,
  props.project.application,
  props.project.no_samples != null ? `${props.project.no_samples} samples` : undefined
].filter(Boolean).join(' · '))

const groups = computed(() => [
  {
    title: 'Project',
    facts: [
      { label: 'Affiliation', value: props.project.affiliation },
      { label: 'Organism', value: props.project.organism },
      { label: 'Priority', value: props.project.priority }
    ]
  },
  {
    title: 'People',
    facts: [
      { label: 'Contact', value: props.project.contact },
      { label: 'Coordinator', value: props.project.coordinator },
      { label: 'Lab responsible', value: props.project.lab_responsible },
      { label: 'Bioinfo responsible', value: props.project.bioinfo_responsible }
    ]
  },
  {
    title: 'Dates',
    facts: [
      { label: 'Open date', value: props.project.open_dateFormatted },
      { label: 'Modified', value: props.project.modification_timeFormatted },
      { label: 'Close date', value: props.project.close_dateFormatted }
    ]
  }
])
</script>

<template>
  <TableExpandedPanel
    :title="title"
    :subtitle="summary"
    :to="`/projects/details/${project.project_id}`"
    link-label="View project details"
  >
    <template #icon>
      <ProjectNumberCircles :project-name="project.project_name" />
    </template>
    <TableFactGroups :groups="groups" />
  </TableExpandedPanel>
</template>
