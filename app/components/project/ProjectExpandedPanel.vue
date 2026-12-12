<script setup lang="ts">
import type { ProjectSummaryListItemSchema } from '~~/schemas/projects'

/*
 * Body of an expanded row in the project table: the project's identity on top, its facts grouped
 * into Project, People and Dates, and the link to the details page. The dates arrive formatted,
 * because the table decides how they are written.
 *
 * The negative margin lets the edge and the tint reach the borders of the table cell. Keep a single
 * root element: the table marks it with `data-expanded-panel` to style the row above.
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
      ['Affiliation', props.project.affiliation],
      ['Organism', props.project.organism],
      ['Priority', props.project.priority]
    ]
  },
  {
    title: 'People',
    facts: [
      ['Contact', props.project.contact],
      ['Coordinator', props.project.coordinator],
      ['Lab responsible', props.project.lab_responsible],
      ['Bioinfo responsible', props.project.bioinfo_responsible]
    ]
  },
  {
    title: 'Dates',
    facts: [
      ['Open date', props.project.open_dateFormatted],
      ['Modified', props.project.modification_timeFormatted],
      ['Close date', props.project.close_dateFormatted]
    ]
  }
])
</script>

<template>
  <div
    class="-m-4 flex flex-col gap-5 bg-background bg-gradient-to-b from-primary-50/60 to-transparent bg-[length:100%_90px] bg-no-repeat px-6 py-5 dark:from-primary-950/60"
    :class="UI_ACCENT_EDGE"
  >
    <div class="flex flex-wrap items-center gap-4">
      <ProjectNumberCircles
        :project-name="project.project_name"
      />
      <div class="min-w-0 flex-1">
        <h3 class="text-xl font-semibold text-primary-500 dark:text-primary-800">
          {{ title }}
        </h3>
        <p class="mt-0.5 text-sm text-muted">
          {{ summary }}
        </p>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-x-8 gap-y-5 text-sm md:grid-cols-3">
      <section
        v-for="group in groups"
        :key="group.title"
      >
        <h4
          class="border-b border-primary-400 pb-1.5 dark:border-primary-800"
          :class="UI_LABEL_STYLE"
        >
          {{ group.title }}
        </h4>
        <dl>
          <div
            v-for="[label, value] in group.facts"
            :key="label ?? ''"
            class="flex justify-between gap-3 pt-2"
          >
            <dt class="text-muted">
              {{ label }}
            </dt>
            <dd class="text-right font-medium">
              {{ value || '—' }}
            </dd>
          </div>
        </dl>
      </section>
    </div>

    <div class="flex justify-end">
      <NButton
        btn="outline-primary"
        size="sm"
        trailing="i-lucide-arrow-right"
        label="View project details"
        :to="`/projects/details/${project.project_id}`"
      />
    </div>
  </div>
</template>
