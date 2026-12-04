<script setup lang="ts">
// The checklist is what a task is opened for most.
definePageMeta({
  redirect: to => ({ path: `/tasks/details/${encodeURIComponent(String(to.params.taskid))}/steps` })
})
</script>

<template>
  <div />
</template>
