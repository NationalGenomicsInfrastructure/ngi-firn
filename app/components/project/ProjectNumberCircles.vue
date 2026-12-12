<script setup lang="ts">
import { projectNameFragments } from '~/utils/projects/name'

/*
 * The trailing numbers of an NGI project name ("P.Name_45_11" → 45, 11) rendered as the signature
 * outlined circles also used in the expanded rows of the project table. Renders nothing if the
 * name carries no such numbers.
 *
 * Always primary. Keep the `avatar` variant a literal attribute: UnoCSS does not generate a
 * variant that only appears in a script expression, and the circles then render unstyled.
 */
const props = withDefaults(defineProps<{
  projectName?: string | null
  size?: 'sm' | 'md' | 'lg'
}>(), {
  projectName: null,
  size: 'md'
})

const fragments = computed(() => projectNameFragments(props.projectName).slice(2, 4).filter(Boolean))
</script>

<template>
  <NAvatarGroup
    v-if="fragments.length"
    :max="2"
    aria-hidden="true"
  >
    <NAvatar
      v-for="fragment in fragments"
      :key="fragment"
      avatar="outline-primary"
      :label="fragment"
      :size="size"
    />
  </NAvatarGroup>
</template>
