<script setup lang="ts">
import { useQuery as useQueryColada } from '@pinia/colada'
import { containerBySlugQuery, containerProjectRefsQuery } from '~/utils/queries/inventory/containers'
import { CONTAINER_TYPE_LABELS } from '~/utils/inventory/equipment'
import { formatTemperature } from '~/utils/inventory/temperature'
import { getContainerStatusMeta, getClassificationBadge, getUnplacedNotice } from '~/utils/inventory/container'
import { isPlacedStatus, placementActionFor } from '~~/schemas/inventory/metadata'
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

const { user } = useUserSession()
const isAdmin = computed(() => user.value?.isAdminClientside ?? false)

const containerTypeLabel = computed(() =>
  container.value ? CONTAINER_TYPE_LABELS[container.value.containerType] : '—'
)

const statusMeta = computed(() =>
  container.value ? getContainerStatusMeta(container.value.status) : null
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

// Lost and expected containers can be stored; stored ones can be moved.
const canStore = computed(() => container.value != null && placementActionFor(container.value.status) !== null)
const canMove = computed(() => container.value != null && isPlacedStatus(container.value.status))
// Unplaced: not held by any parent (e.g. expected, disposed, consigned or marked missing).
const unplacedNotice = computed(() => container.value && !container.value.parentRef
  ? getUnplacedNotice(container.value.status, 'container')
  : null)

const infoFields = computed(() => {
  if (!container.value) {
    return []
  }

  return [
    { icon: 'i-lucide-key-round', label: 'Identifier', value: container.value.slug },
    { icon: 'i-lucide-package', label: 'Type', value: containerTypeLabel.value },
    { icon: 'i-lucide-tag', label: 'Classification', value: container.value.classification ?? 'Uncategorized' },
    { icon: 'i-lucide-thermometer', label: 'Temperature', value: formatTemperature(container.value.temperatureCategory, container.value.temperatureCelsius) },
    { icon: 'i-lucide-activity', label: 'Status', value: statusMeta.value?.label ?? container.value.status },
    { icon: 'i-lucide-scan-barcode', label: 'Barcode', value: container.value.barcode ?? '—' },
    { icon: 'i-lucide-grid-3x3', label: 'Position', value: container.value.positionParent?.label ?? '—' },
    { icon: 'i-lucide-layout-template', label: 'Template', value: container.value.templateId ?? '—' },
    { icon: 'i-lucide-align-left', label: 'Description', value: container.value.description ?? '—' }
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
      <InventoryTabs />

      <NCard
        card="outline-gray"
        class="border-t-6 border-t-primary-100 dark:border-t-primary-900"
        :_card-content="{ class: 'space-y-4 py-4' }"
      >
        <header class="flex flex-wrap items-center justify-between gap-3">
          <CardHeading
            :title="container.name"
            icon="i-lucide-package"
            :description="container.label ? `Container · ${container.label}` : 'Container'"
          />
          <div class="flex items-center gap-2">
            <NBadge
              :label="container.classification ?? 'Uncategorized'"
              :badge="container.classification ? getClassificationBadge(container.classification) : 'soft-gray'"
            />
            <NBadge
              v-if="statusMeta"
              :label="statusMeta.label"
              :icon="statusMeta.icon"
              :badge="statusMeta.badge"
            />
          </div>
        </header>

        <template v-if="container.activeFlags && container.activeFlags.length">
          <NSeparator />

          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium">
              Active flags
            </span>
            <BadgesInventoryFlag
              v-for="flag in container.activeFlags"
              :key="flag.kind"
              :flag="flag.kind"
              :comment="flag.comment"
            />
          </div>
        </template>

        <NSeparator />

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4 text-sm">
          <IndicatorIconText
            v-for="field in infoFields"
            :key="field.label"
            :icon="field.icon"
            :label="field.label"
            :value="field.value"
            :class="field.label === 'Description' ? 'sm:col-span-2' : undefined"
          />
        </div>

        <NSeparator />

        <footer class="flex flex-wrap items-center justify-end gap-2">
          <DialogAlterContainers :containers="[container]" />
          <DialogLocateContainers
            v-if="canStore"
            :containers="[container]"
          />
          <DialogInventoryBarcode
            entity-kind="container"
            :slug="container.slug"
            :name="container.name"
            :barcode="container.barcode ?? null"
          />
          <DialogCloneInventoryEntity
            v-if="container.parentRef"
            :source="{ kind: 'container', entity: container }"
          />
          <DrawerInventoryContainerEdit :container="container" />
          <DialogDeleteContainer
            v-if="isAdmin"
            :containers="[container]"
          />
        </footer>
      </NCard>

      <NCard
        v-if="container.parentRef"
        card="outline-gray"
      >
        <template #header>
          <CardHeading
            title="Container location"
            icon="i-lucide-map-pin"
            description="The parent that directly holds this container."
          />
        </template>
        <IndicatorIconLarge
          :icon="parentIcon"
          label="Stored in"
          :value="`${container.parentRef.name} (${container.parentRef.slug})`"
        />

        <NSeparator />

        <div class="flex flex-wrap items-center justify-end gap-2">
          <DialogMoveContainer
            v-if="canMove"
            :container="container"
          />
          <NButton
            label="Open parent"
            btn="soft-primary hover:outline-primary"
            :leading="parentIcon"
            :to="parentRoute ?? undefined"
          />
        </div>
      </NCard>

      <NCard
        v-else-if="unplacedNotice"
        card="outline-gray"
      >
        <template #header>
          <CardHeading
            title="Container location"
            icon="i-lucide-map-pin"
            description="This container is not currently stored in any parent."
          />
        </template>
        <NAlert
          :alert="unplacedNotice.alert"
          :title="unplacedNotice.title"
          :icon="unplacedNotice.icon"
        >
          <p class="text-sm">
            {{ unplacedNotice.text }}
          </p>
        </NAlert>
      </NCard>

      <NCard
        card="outline-gray"
      >
        <template #header>
          <CardHeading
            title="Project information"
            icon="i-lucide-folder"
            description="Projects associated with this container."
          />
        </template>
        <div class="space-y-3">
          <p
            v-if="!container.projectRefs?.length"
            class="text-sm text-muted"
          >
            Not linked to any project.
          </p>
          <ProjectRefCard
            v-for="project in projects"
            :key="project.projectId"
            :project="project"
            :unlinking="isUnlinking"
            @unlink="removeProjectRef({ containerSlug: container.slug, projectId: project.projectId })"
          />
        </div>
        <NSeparator />
        <div class="flex justify-end">
          <DialogLinkProject :entities="linkable" />
        </div>
      </NCard>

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
