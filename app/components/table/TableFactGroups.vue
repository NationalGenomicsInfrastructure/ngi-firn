<script setup lang="ts">
/* Read-only facts of a record in captioned columns, label left and value right. */
defineProps<{
  groups: {
    title: string
    facts: { label: string, value?: string | null, valueClass?: string }[]
  }[]
}>()
</script>

<template>
  <div class="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-3">
    <section
      v-for="group in groups"
      :key="group.title"
    >
      <h4
        class="border-b border-primary-200 pb-1.5 dark:border-primary-800"
        :class="UI_LABEL_STYLE"
      >
        {{ group.title }}
      </h4>
      <dl>
        <div
          v-for="fact in group.facts"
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
    </section>
  </div>
</template>
