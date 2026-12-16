<script setup lang="ts">
/*
 * Actions on the thing a page shows, placed under the page title and above the tabs, so it stays
 * in place when the tab changes. A pale strip rather than a card: it must not compete with the
 * panels below it.
 *
 * - `#lead`    The one action that is the likely next step in the current state (solid button),
 *              followed by a divider. Leave it out when no action stands out.
 * - default    The everyday actions (`soft-primary hover:outline-primary`, neutral ones
 *              `soft-gray hover:outline-gray`).
 * - `#end`     Pushed to the right, for what closes or removes something
 *              (`soft-error hover:outline-error`, behind a confirmation).
 *
 * Render it only when there is at least one action.
 */
defineProps<{
  /* Accessible name, e.g. "Task actions". */
  label: string
}>()
</script>

<template>
  <div
    role="toolbar"
    :aria-label="label"
    class="flex flex-wrap items-center gap-2 rounded-lg p-2 border-b-2 border-primary/20 dark:border-primary-700 bg-primary-50 dark:bg-primary/25"
  >
    <slot name="lead" />
    <span
      v-if="$slots.lead && $slots.default"
      class="mx-1 h-6 w-px self-center bg-border"
      aria-hidden="true"
    />
    <slot />
    <div
      v-if="$slots.end"
      class="ml-auto flex flex-wrap items-center justify-end gap-2"
    >
      <slot name="end" />
    </div>
  </div>
</template>
