<script setup lang="ts">
import type { DisplayTask } from '~~/types/productivity'

defineProps<{
  task: DisplayTask
}>()
</script>

<template>
  <CardTask :task="task" />
</template>
