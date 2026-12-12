<script setup lang="ts">
/*
 * Expanded row of the user administration tables: account IDs and a token summary in one line,
 * the administration actions stacked beside them. Key it by user: the permissions dialog keeps
 * its own copy of the user's state.
 */
import type { DisplayUserToAdmin } from '~~/types/auth'
import { getExpirationStatus } from '~/utils/dates/formatting'
import { displayUserName } from '~/utils/users/display'

const props = defineProps<{
  user: DisplayUserToAdmin
}>()

const name = computed(() => displayUserName(props.user))

const state = computed(() => {
  if (props.user.isRetired) return { label: 'Retired', badge: 'soft-gray' }
  if (props.user.allowLogin) return { label: 'Active', badge: 'soft-success' }
  return { label: 'Pending', badge: 'soft-warning' }
})

const tokenSummary = computed(() => {
  const tokens = props.user.tokens ?? []
  if (tokens.length === 0) return 'None'

  const statuses = tokens.map(token => getExpirationStatus(token.expiresAt))
  const expiringSoon = statuses.filter(status => status === 'expiring-soon').length
  const expired = statuses.filter(status => status === 'expired').length

  return [
    String(tokens.length),
    expiringSoon > 0 ? `${expiringSoon} expiring soon` : undefined,
    expired > 0 ? `${expired} expired` : undefined
  ].filter(Boolean).join(' · ')
})
</script>

<template>
  <TableExpandedPanel>
    <div class="flex flex-wrap items-center gap-x-6 gap-y-4">
      <NAvatarGroup
        :max="2"
        class="flex-shrink-0"
      >
        <NAvatar
          :src="user.googleAvatar ?? undefined"
          :alt="name"
          size="lg"
          avatar="solid-primary"
        >
          <template #fallback>
            <NIcon
              name="i-lucide-snowflake"
              class="text-primary-100"
            />
          </template>
        </NAvatar>
        <NAvatar
          v-if="user.githubAvatar"
          :src="user.githubAvatar"
          :alt="`GitHub avatar of ${name}`"
          size="lg"
          avatar="solid-primary"
        />
      </NAvatarGroup>

      <div class="min-w-[260px] flex-1">
        <div class="flex flex-wrap items-center gap-3">
          <h3 class="text-xl font-semibold">
            {{ name }}
          </h3>
          <NBadge
            :badge="state.badge"
            :label="state.label"
          />
        </div>
        <dl class="mt-2 flex flex-wrap gap-x-6 gap-y-1.5">
          <div class="flex gap-1.5">
            <dt class="text-muted">
              Firn ID
            </dt>
            <dd class="font-semibold">
              {{ user.firnId || '—' }}
            </dd>
          </div>
          <div class="flex gap-1.5">
            <dt class="text-muted">
              Google ID
            </dt>
            <dd class="font-semibold break-all">
              {{ user.googleId ?? '—' }}
            </dd>
          </div>
          <div class="flex gap-1.5">
            <dt class="text-muted">
              GitHub ID
            </dt>
            <dd class="font-semibold">
              <NLink
                v-if="user.githubUrl"
                :to="user.githubUrl"
                :label="String(user.githubId)"
                external
              />
              <template v-else>
                Not linked
              </template>
            </dd>
          </div>
          <div class="flex gap-1.5">
            <dt class="text-muted">
              Tokens
            </dt>
            <dd class="font-semibold">
              {{ tokenSummary }}
            </dd>
          </div>
        </dl>
      </div>

      <div class="flex flex-shrink-0 flex-col gap-2">
        <DialogSetUserPermissions
          :allow-login="user.allowLogin"
          :is-retired="user.isRetired"
          :is-admin="user.isAdmin"
          :google-id="user.googleId!"
          :google-given-name="user.googleGivenName ?? ''"
          :google-family-name="user.googleFamilyName ?? ''"
        />
        <DrawerAdminTokens
          :tokens="user.tokens"
          :google-id="user.googleId!"
          :google-email="user.googleEmail"
          :google-given-name="user.googleGivenName ?? ''"
          :google-family-name="user.googleFamilyName ?? ''"
        />
        <DialogDeleteUser
          :google-id="user.googleId!"
          :google-given-name="user.googleGivenName ?? ''"
          :google-family-name="user.googleFamilyName ?? ''"
        />
      </div>
    </div>
  </TableExpandedPanel>
</template>
