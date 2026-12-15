<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import { containerBySlugQuery, containerProjectRefsQuery } from '~/utils/queries/inventory/containers'
import { CONTAINER_TYPE_ICONS, CONTAINER_TYPE_LABELS } from '~/utils/inventory/equipment'
import { formatTemperature } from '~/utils/inventory/temperature'
import { CONTAINER_FIELD_ICONS, getContainerStatusMeta, getUnplacedNotice } from '~/utils/inventory/container'
import type { DetailSection } from '~/utils/inventory/detailFields'
import { removeProjectRef as useRemoveProjectRef } from '~/utils/mutations/inventory/containers'

definePageMeta({
  layout: 'private'
})

const route = useRoute()
const slug = computed(() => {
  const value = route.params.slug
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
})

const { state: containerState, asyncStatus: containerStatus } = useQueryColada(
  () => containerBySlugQuery(slug.value)
)

const isLoading = computed(() => containerStatus.value === 'loading')
const isError = computed(() => containerState.value.status === 'error')

const errorMessage = computed(() => {
  if (containerState.value.status !== 'error') {
    return undefined
  }

  const message = containerState.value.error?.message
  return message != null && message.length > 0 ? message : 'Something went wrong while loading container details.'
})

const container = computed(() =>
  containerState.value.status === 'success' ? containerState.value.data : null
)

const { state: projectState } = useQueryColada(() => ({
  ...containerProjectRefsQuery(slug.value),
  enabled: (container.value?.projectRefs?.length ?? 0) > 0
}))
// Filter by the (optimistically updated) container refs: the project query is disabled once the last link is removed and would keep showing stale cards.
const projects = computed(() => {
  if (projectState.value.status !== 'success') return []
  const linked = new Set(container.value?.projectRefs?.map(ref => ref.slug))
  return projectState.value.data.filter(project => linked.has(project.projectId))
})
const { removeProjectRef, isLoading: isUnlinking } = useRemoveProjectRef()
const linkable = computed(() => container.value
  ? [{ entityKind: 'container' as const, slug: container.value.slug, name: container.value.name, projectRefs: container.value.projectRefs }]
  : [])

const containerTypeLabel = computed(() =>
  container.value ? CONTAINER_TYPE_LABELS[container.value.containerType] : '—'
)

const parentRoute = computed(() => {
  const parent = container.value?.parentRef
  if (!parent) return null
  if (parent.kind === 'equipment') {
    return `/inventory/equipment/${encodeURIComponent(parent.slug)}/details`
  }
  return `/inventory/containers/${encodeURIComponent(parent.slug)}`
})

const parentIcon = computed(() =>
  container.value?.parentRef?.kind === 'container' ? 'i-lucide-package' : 'i-lucide-refrigerator'
)

// Unplaced: not held by any parent (e.g. expected, disposed, consigned or marked missing).
const unplacedNotice = computed(() => container.value && !container.value.parentRef
  ? getUnplacedNotice(container.value.status, 'container')
  : null)

const subtitle = computed(() => [containerTypeLabel.value, container.value?.label].filter(Boolean).join(' · '))

const sections = computed((): DetailSection[] => {
  const current = container.value
  if (!current) return []
  return [
    {
      title: 'Location',
      prominent: true,
      fields: [
        { icon: parentIcon.value, label: 'Stored in', value: current.parentRef ? `${current.parentRef.name} (${current.parentRef.slug})` : null, to: parentRoute.value },
        { icon: CONTAINER_FIELD_ICONS.position, label: 'Position', value: current.positionParent?.label },
        { icon: CONTAINER_FIELD_ICONS.temperature, label: 'Temperature', value: formatTemperature(current.temperatureCategory, current.temperatureCelsius) }
      ]
    },
    {
      title: 'Identity',
      fields: [
        { icon: CONTAINER_FIELD_ICONS.identifier, label: 'Identifier', value: current.slug },
        { icon: CONTAINER_FIELD_ICONS.type, label: 'Type', value: containerTypeLabel.value },
        { icon: CONTAINER_FIELD_ICONS.classification, label: 'Classification', value: current.classification ?? 'Uncategorized' },
        { icon: CONTAINER_FIELD_ICONS.status, label: 'Status', value: getContainerStatusMeta(current.status).label },
        { icon: CONTAINER_FIELD_ICONS.barcode, label: 'Barcode', value: current.barcode },
        { icon: CONTAINER_FIELD_ICONS.template, label: 'Template', value: current.templateId }
      ]
    }
  ]
})
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      :title="container ? `${container.name} — Details` : 'Container details'"
      :description="containerTypeLabel"
    />

    <NAlert
      v-if="isLoading"
      alert="border-gray"
      title="Loading container..."
      description="Fetching container details."
      icon="i-lucide-loader-2"
      class="mt-6"
    />

    <NAlert
      v-else-if="isError"
      alert="border-error"
      title="Error loading container"
      :description="errorMessage"
      icon="i-lucide-alert-circle"
      class="mt-6"
    />

    <NAlert
      v-else-if="container == null"
      alert="border-warning"
      title="Container not found"
      description="No container exists for the provided identifier."
      icon="i-lucide-search-x"
      class="mt-6"
    />

    <div
      v-else
      class="mt-6 space-y-6"
    >
      <InventoryContainerToolbar :container="container" />
      <InventoryTabs />

      <InventoryDetailPanel
        :title="container.name"
        :subtitle="subtitle"
        :icon="CONTAINER_TYPE_ICONS[container.containerType]"
        :classification="container.classification"
        :status="container.status"
        :active-flags="container.activeFlags"
        :sections="sections"
        :unplaced-notice="unplacedNotice"
        :description="container.description"
      />

      <InventoryDetailProjects
        :count="container.projectRefs?.length ?? 0"
        :projects="projects"
        :unlinking="isUnlinking"
        :linkable="linkable"
        @unlink="projectId => removeProjectRef({ containerSlug: container!.slug, projectId })"
      />

      <div class="flex justify-end mt-4">
        <NButton
          btn="ghost-gray"
          leading="i-lucide-arrow-left"
          size="sm"
          label="Back to containers"
          to="/inventory/containers"
        />
      </div>
    </div>
  </main>
</template>
