<script setup lang="ts">
/*
 * Heading for a block of content on a page. Pick the variant by how busy the page is.
 *
 * - `rule`    (default) Small uppercase caption with an optional meta text and a hairline that
 *             runs to the right edge. Use it to introduce a list or table ("Results").
 * - `section` Display-font heading behind a short primary bar (or an icon), with an optional
 *             `#badge` slot. Use it to separate categories on calm pages ("Inventory pages").
 * - `anchor`  Larger display-font heading with an icon tile, an optional `count` pill and a rule.
 *             Use it where tables, tiles and other strong colors would swallow a `section`.
 */
withDefaults(defineProps<{
  title: string
  variant?: 'rule' | 'section' | 'anchor'
  /* Muted text next to a `rule` heading, e.g. "12 matches". */
  meta?: string
  /* Icon of a `section` or `anchor` heading. */
  icon?: string
  /* Number of entries under an `anchor` heading; leave unset while unknown. */
  count?: number
  /* Heading level; pick the one that fits the page outline. */
  as?: 'h2' | 'h3'
}>(), {
  variant: 'rule',
  meta: undefined,
  icon: undefined,
  count: undefined,
  as: 'h2'
})
</script>

<template>
  <div
    v-if="variant === 'rule'"
    class="flex items-baseline gap-3"
  >
    <component
      :is="as"
      :class="UI_LABEL_STYLE"
    >
      {{ title }}
    </component>
    <span
      v-if="meta"
      class="text-sm text-muted"
    >{{ meta }}</span>
    <div
      class="h-px flex-1 bg-border"
      aria-hidden="true"
    />
  </div>

  <div
    v-else-if="variant === 'anchor'"
    class="flex items-center gap-3.5"
  >
    <span
      v-if="icon"
      class="flex size-11 shrink-0 p-2 items-center justify-center rounded-[10px] bg-primary-700 text-white dark:bg-primary-600"
      aria-hidden="true"
    >
      <NIcon
        :name="icon"
        class="text-2xl"
      />
    </span>
    <component
      :is="as"
      class="min-w-0 font-display text-[30px] font-semibold leading-tight"
    >
      {{ title }}
    </component>
    <span
      v-if="count !== undefined"
      class="rounded-full bg-primary-50 px-2.5 py-0.5 text-sm font-semibold text-primary-700 dark:bg-primary-900 dark:text-primary-200"
    >{{ count }}</span>
    <slot name="badge" />
    <div
      class="h-0.5 min-w-6 flex-1 bg-primary-200 dark:bg-primary-800"
      aria-hidden="true"
    />
  </div>

  <div
    v-else
    class="flex items-center gap-3"
  >
    <NIcon
      v-if="icon"
      :name="icon"
      class="shrink-0 text-2xl text-primary-700 dark:text-primary-400"
    />
    <span
      v-else
      class="h-[26px] w-1.5 shrink-0 rounded-full bg-primary-700 dark:bg-primary-500"
      aria-hidden="true"
    />
    <component
      :is="as"
      class="font-display text-[26px] font-semibold leading-tight"
    >
      {{ title }}
    </component>
    <slot name="badge" />
  </div>
</template>
