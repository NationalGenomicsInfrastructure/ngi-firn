<script setup lang="ts">
import type { Component } from 'vue'
import {
  CardWelcome,
  DashboardWidgetNewProjects,
  DashboardWidgetProjectBookmarks,
  DashboardWidgetQuicklinks,
  DashboardWidgetUnclaimedTasks,
  DashboardWidgetUrgentTasks,
  DashboardWidgetUserRequests,
  DashboardWidgetWorkInProgress
} from '#components'
import type { DashboardWidgetId } from '~~/schemas/dashboard'
import { hasTrpcErrorCode } from '~/utils/errors'

definePageMeta({
  layout: 'private'
})

const WIDGET_COMPONENTS: Record<DashboardWidgetId, Component> = {
  'welcome': CardWelcome,
  'project-bookmarks': DashboardWidgetProjectBookmarks,
  'quicklinks': DashboardWidgetQuicklinks,
  'urgent-tasks': DashboardWidgetUrgentTasks,
  'work-in-progress': DashboardWidgetWorkInProgress,
  'unclaimed-tasks': DashboardWidgetUnclaimedTasks,
  'new-projects': DashboardWidgetNewProjects,
  'user-requests': DashboardWidgetUserRequests
}

const { setOpen } = useSidebar()
const { session } = useUserSession()
const { authStatusWatcher } = useAuthStatusToast()

const { state } = useMyLandingPage()

const visibleWidgets = computed(() => state.value.data?.widgets.filter(widget => widget.visible))

// A newly registered user can already open this page, but has no settings until approved.
const isUnapproved = computed(() => hasTrpcErrorCode(state.value.error, 'UNAUTHORIZED'))

onMounted(() => {
  setOpen(false)
  if (session.value?.authStatus) {
    session.value.authStatus = undefined
  }
})

onUnmounted(() => {
  if (authStatusWatcher) {
    authStatusWatcher()
  }
})
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Welcome to Firn!"
    />

    <PageToolbar
      label="Landing page actions"
      class="mb-8"
    >
      <NButton
        btn="soft-gray hover:outline-gray"
        leading="i-lucide-layout-dashboard"
        label="Customise this page"
        :disabled="!state.data"
        @click="navigateTo('/settings/landing-page')"
      />
    </PageToolbar>

    <div
      v-if="visibleWidgets?.length"
      class="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start"
    >
      <div
        v-for="widget in visibleWidgets"
        :key="widget.id"
        class="min-w-0"
      >
        <component :is="WIDGET_COMPONENTS[widget.id]" />
      </div>
    </div>

    <p
      v-else-if="visibleWidgets"
      class="text-center text-muted"
    >
      All widgets are hidden.
      <NLink
        to="/settings/landing-page"
        class="underline text-primary"
      >
        Choose what to show
      </NLink>
    </p>

    <div
      v-else-if="state.status === 'error'"
      class="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start"
    >
      <CardWelcome />
      <NAlert
        v-if="!isUnapproved"
        alert="border-error"
        title="Could not load your landing page"
        :description="state.error.message || 'Something went wrong. Please try again.'"
        icon="i-lucide-alert-circle"
      />
    </div>

    <div
      v-else
      class="grid grid-cols-1 lg:grid-cols-2 gap-8"
    >
      <NSkeleton class="h-64 w-full" />
      <NSkeleton class="h-64 w-full" />
    </div>
  </main>
</template>
