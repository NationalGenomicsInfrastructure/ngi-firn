<script setup lang="ts">
/*
 * Surface of a detail page: an optional head (icon, title, subtitle, badges beside it), the
 * content and a footer row. The first panel of a page carries the primary left edge and the faint
 * gradient; further panels on the same page use `edge="gray"` so they do not compete with it or
 * with the content next to them. For a card with a `CardHeading` use `NCard`, for a card without
 * any head `CardAccent`.
 *
 * `#icon` and `#aside` sit beside the title, `#footer` is right-aligned and for actions.
 */
withDefaults(defineProps<{
  title?: string
  subtitle?: string
  edge?: 'primary' | 'gray'
  /* Heading level; pick the one that fits the page outline. */
  as?: 'h2' | 'h3'
}>(), {
  title: undefined,
  subtitle: undefined,
  edge: 'primary',
  as: 'h2'
})
</script>

<template>
  <section
    class="flex flex-col gap-5 rounded-[10px] border border-base bg-background px-6 py-5 text-sm shadow-sm"
    :class="edge === 'primary'
      ? [UI_ACCENT_EDGE, 'bg-gradient-to-b from-primary-50/60 to-transparent bg-[length:100%_80px] bg-no-repeat dark:from-primary-950/60']
      : UI_NEUTRAL_EDGE"
  >
    <div
      v-if="title"
      class="flex flex-wrap items-center gap-4"
    >
      <slot name="icon" />
      <div class="min-w-0 flex-1">
        <component
          :is="as"
          class="text-xl font-semibold"
        >
          {{ title }}
        </component>
        <p
          v-if="subtitle"
          class="mt-0.5 text-muted"
        >
          {{ subtitle }}
        </p>
      </div>
      <slot name="aside" />
    </div>

    <slot />

    <div
      v-if="$slots.footer"
      class="flex flex-wrap items-center justify-end gap-2"
    >
      <slot name="footer" />
    </div>
  </section>
</template>
