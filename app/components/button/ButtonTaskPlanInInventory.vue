<script setup lang="ts">
import type { DisplayTask } from '~~/types/productivity'

/*
 * Starts planning the task's steps from the inventory pages, which then show the planning banner.
 * Render it only when the server offers step planning (task.actions.planSteps).
 */
const props = defineProps<{
  task: DisplayTask
}>()

const { start } = usePlanningSession()

async function planInInventory() {
  start({ taskSlug: props.task.slug, title: props.task.title })
  await navigateTo('/inventory')
}
</script>

<template>
  <NButton
    size="sm"
    btn="solid-primary hover:outline-primary"
    leading="i-lucide-clipboard-pen"
    label="Record inventory actions as steps"
    @click="planInInventory"
  />
</template>
