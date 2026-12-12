<script setup lang="ts">
const { state } = useMyLandingPage()

const quicklinks = computed(() => state.value.data?.quicklinks ?? [])

function isExternal(url: string): boolean {
  return !url.startsWith('/')
}
</script>

<template>
  <section class="min-w-0">
    <ul
      v-if="quicklinks.length"
      class="grid grid-cols-2 sm:grid-cols-3 gap-3"
    >
      <li
        v-for="link in quicklinks"
        :key="link.id"
        class="bg-gradient-to-br from-primary-300/20 via-primary-500/20 to-primary-700/20"
      >
        <NuxtLink
          :to="link.url"
          :external="isExternal(link.url)"
          :target="isExternal(link.url) ? '_blank' : undefined"
          :rel="isExternal(link.url) ? 'noopener noreferrer' : undefined"
          class="flex h-full min-h-24 flex-col items-center justify-center gap-2 rounded-lg border border-muted p-3 text-center transition-colors hover:border-primary hover:bg-muted/30"
        >
          <NIcon
            :name="link.icon"
            class="text-3xl text-primary-700 dark:text-primary-400"
          />
          <span class="text-sm font-semibold break-words">
            {{ link.label }}
            <NIcon
              v-if="isExternal(link.url)"
              name="i-lucide-external-link"
              class="text-xs text-muted"
              aria-label="Opens in a new tab"
            />
          </span>
        </NuxtLink>
      </li>
    </ul>
    <div
      v-else
      class="flex flex-col items-center gap-2 rounded-lg border border-dashed border-muted p-8 text-center text-muted"
    >
      <NIcon
        name="i-lucide-link"
        class="text-3xl"
      />
      <p class="text-sm">
        No quicklinks yet.
      </p>
      <NButton
        btn="soft-gray hover:outline-gray"
        size="sm"
        label="Add quicklinks"
        to="/settings/landing-page"
      />
    </div>
  </section>
</template>
