<script setup lang="ts">
import type { ProjectSummary } from '~~/types/projects'

/*
 * What the overview does not show: documents, signatures, comments and the summary links. The
 * people and the progress are part of the overview panel.
 */
const props = defineProps<{
  projectSummary?: ProjectSummary
  projectSummaryLinks?: [string, string][]
}>()

function pick(defs: { label: string, key: keyof ProjectSummary }[]) {
  return defs
    .map(({ label, key }) => ({ label, value: props.projectSummary?.[key] == null ? '' : String(props.projectSummary[key]).trim() }))
    .filter(fact => fact.value !== '')
}

const groups = computed(() => [
  {
    title: 'Documents',
    facts: pick([
      { label: 'Method document', key: 'method_document' },
      { label: 'Document version', key: 'document_version' },
      { label: 'Instructions', key: 'instructions' }
    ])
  },
  {
    title: 'Signatures',
    facts: pick([
      { label: 'Queued', key: 'signature_queued' },
      { label: 'All sequenced', key: 'signature_all_samples_sequenced' },
      { label: 'All delivered', key: 'signature_all_raw_data_delivered' }
    ])
  }
].filter(group => group.facts.length))

const comments = computed(() => pick([{ label: 'Comments', key: 'comments' }])[0]?.value)
const fieldCount = computed(() => groups.value.reduce((sum, group) => sum + group.facts.length, 0) + (comments.value ? 1 : 0))
</script>

<template>
  <PageSectionHeading
    title="Project summary"
    :meta="`${fieldCount} fields`"
    class="mb-3 mt-8"
  />
  <CardPanel edge="gray">
    <p
      v-if="!fieldCount && !projectSummaryLinks?.length"
      class="text-muted"
    >
      No summary available.
    </p>

    <div
      v-if="groups.length"
      class="grid grid-cols-[repeat(auto-fit,minmax(16rem,1fr))] gap-x-8 gap-y-5"
    >
      <TableFactGroup
        v-for="group in groups"
        :key="group.title"
        :title="group.title"
        :facts="group.facts"
      />
    </div>

    <TableFactGroup
      v-if="comments"
      title="Comments"
    >
      <p class="mt-2 max-w-prose whitespace-pre-line">
        {{ comments }}
      </p>
    </TableFactGroup>

    <div
      v-if="projectSummaryLinks?.length"
      class="flex flex-wrap items-center gap-2"
    >
      <span :class="UI_LABEL_STYLE">Summary links</span>
      <NButton
        v-for="([url, label], index) in projectSummaryLinks"
        :key="index"
        btn="soft-primary hover:outline-primary"
        size="sm"
        trailing="i-lucide-external-link"
        :label="label"
        :to="url"
        target="_blank"
        rel="noopener"
      />
    </div>
  </CardPanel>
</template>
