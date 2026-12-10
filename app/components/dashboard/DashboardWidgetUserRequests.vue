<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { pendingUsersQuery } from '~/utils/queries/users'

// The server offers this widget to administrators only.
const { state, asyncStatus } = useQuery(pendingUsersQuery)
</script>

<template>
  <section class="min-w-0 overflow-x-auto">
    <NAlert
      v-if="state.status === 'error'"
      alert="border-error"
      title="Could not load user requests"
      :description="state.error.message || 'Something went wrong. Please try again.'"
      icon="i-lucide-alert-circle"
    />
    <TableUserAdminPendingApproval
      v-else
      :users="state.data ?? []"
      :loading="asyncStatus === 'loading'"
    />
  </section>
</template>
