<script setup lang="ts">
/*
 * One captioned column of an expanded row: read-only facts, label left and value right, or any
 * other content in the default slot.
 */
withDefaults(defineProps<{
  title: string
  facts?: { label: string, value?: string | null, valueClass?: string }[]
}>(), { facts: () => [] })
</script>

<template>
  <section>
    <h4
      class="border-b border-primary-400 pb-1.5 dark:border-primary-800"
      :class="UI_LABEL_STYLE"
    >
      {{ title }}
    </h4>
    <slot>
      <dl>
        <div
          v-for="fact in facts"
          :key="fact.label"
          class="flex justify-between gap-3 pt-2"
        >
          <dt class="text-muted">
            {{ fact.label }}
          </dt>
          <dd
            class="text-right font-medium"
            :class="fact.valueClass"
          >
            {{ fact.value || '—' }}
          </dd>
        </div>
      </dl>
    </slot>
  </section>
</template>
