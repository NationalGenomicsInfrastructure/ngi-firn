<script setup lang="ts">
const tabs = [
  { label: 'Contents', to: 'contents', icon: 'i-lucide-package-open' },
  { label: 'Details', to: 'details', icon: 'i-lucide-book-open-text' },
  { label: 'Log', to: 'log', icon: 'i-lucide-clipboard-clock' }
] as const
</script>

<template>
  <PageTabs :tabs="tabs" />
</template>
