<script setup lang="ts">
import { useMounted } from '@vueuse/core'
import { useStoredPlanningSession } from '~/composables/usePlanningSession'

/*
 * Wraps a control that cannot be planned. While this tab plans a task, the slot is told to disable
 * itself and the reason shows as a tooltip. The tooltip sits on a wrapper element, because a
 * disabled button gets no hover events; wrap a whole dialog or drawer, not the button in its
 * trigger slot. A disabled NButton with `to` can still navigate, so drop `to` while locked.
 */
const props = withDefaults(defineProps<{
  /* False leaves the control alone, e.g. for the other entries of a generated list. */
  when?: boolean
  /* The wrapper takes the place of a stretched child (grid cell, full-width button). */
  fill?: boolean
}>(), {
  when: true,
  fill: false
})

const session = useStoredPlanningSession()
/* The server knows no session, so lock only once mounted to keep hydration consistent. */
const isMounted = useMounted()
const locked = computed(() => props.when && isMounted.value && session.value !== null)
</script>

<template>
  <NTooltip
    v-if="locked"
    content="Not available while planning"
  >
    <span
      class="cursor-not-allowed"
      :class="fill ? 'grid' : 'inline-flex'"
      tabindex="0"
    >
      <slot :locked="true" />
    </span>
  </NTooltip>
  <slot
    v-else
    :locked="false"
  />
</template>
