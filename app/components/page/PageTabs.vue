<script setup lang="ts">
/*
 * The tab bar of a thing with several pages, e.g. .../[slug]/details and .../[slug]/log. Tabs are
 * links, so each has its own address; `to` is the last path segment.
 */
const props = defineProps<{
  tabs: readonly { label: string, to: string, icon: string }[]
}>()

const route = useRoute()

const segments = computed(() => route.path.replace(/\/$/, '').split('/'))
const activeTab = computed(() => segments.value.at(-1) ?? '')

// Strip the current tab segment to get the base path of the thing shown.
const basePath = computed(() => {
  const isTab = props.tabs.some(tab => tab.to === activeTab.value)
  return (isTab ? segments.value.slice(0, -1) : segments.value).join('/')
})
</script>

<template>
  <div class="flex justify-center">
    <nav class="tabs-list">
      <NButton
        v-for="tab in tabs"
        :key="tab.to"
        :label="tab.label"
        :leading="tab.icon"
        :btn="activeTab === tab.to ? 'soft-black' : 'ghost-gray'"
        :aria-current="activeTab === tab.to ? 'page' : undefined"
        size="sm"
        :to="`${basePath}/${tab.to}`"
        class="tabs-trigger"
      />
    </nav>
  </div>
</template>
