<script setup lang="ts">
const tabs = [
  { label: 'Details', to: 'details', icon: 'i-lucide-book-open-text' },
  { label: 'Action log', to: 'log', icon: 'i-lucide-clipboard-clock' }
] as const
</script>

<template>
  <PageTabs :tabs="tabs" />
</template>
