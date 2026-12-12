<script setup lang="ts">
/*
 * Frame of an expanded table row: an optional icon, the title, the content and a link to the
 * details page. Without `title` there is no head, without `to` no link.
 * `#aside` sits beside the title, `#actions` before the link.
 * Give the table `tableBody: UI_TABLE_EXPANDABLE_BODY` to tint the open row.
 *
 * The negative margin lets the edge and the tint reach the borders of the table cell. Keep a single
 * root element: it carries the `data-expanded-panel` marker that the table styles the row above by.
 */
withDefaults(defineProps<{
  title?: string
  subtitle?: string
  to?: string
  linkLabel?: string
}>(), {
  title: undefined,
  subtitle: undefined,
  to: undefined,
  linkLabel: undefined
})
</script>

<template>
  <div
    data-expanded-panel
    class="-m-4 flex flex-col gap-5 bg-background bg-gradient-to-b from-primary-50/60 to-transparent bg-[length:100%_90px] bg-no-repeat px-6 py-5 text-sm dark:from-primary-950/60"
    :class="UI_ACCENT_EDGE"
  >
    <div
      v-if="title"
      class="flex flex-wrap items-center gap-4"
    >
      <slot name="icon" />
      <div class="min-w-0 flex-1">
        <h3 class="text-xl font-semibold">
          {{ title }}
        </h3>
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
      v-if="to || $slots.footer || $slots.actions"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <div class="min-w-0">
        <slot name="footer" />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <slot name="actions" />
        <NButton
          v-if="to"
          btn="outline-primary"
          size="sm"
          trailing="i-lucide-arrow-right"
          :label="linkLabel"
          :to="to"
        />
      </div>
    </div>
  </div>
</template>
