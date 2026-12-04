<script setup lang="ts">
const tabs = [
  { label: 'Details', to: 'details', icon: 'i-lucide-book-open-text' },
  { label: 'Steps', to: 'steps', icon: 'i-lucide-list-checks' },
  { label: 'Work', to: 'work', icon: 'i-lucide-clipboard-check' }
] as const
</script>

<template>
  <PageTabs :tabs="tabs" />
</template>
