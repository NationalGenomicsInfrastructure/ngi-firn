<script setup lang="ts">
import type { TimelinePoint } from '~/utils/timeline'

/*
 * Points in time on a vertical rail, oldest first. Filled dots are things that happened, hollow
 * ones are today and what is still to come. Used for the key dates of a project and its full
 * timeline; meant for the lifecycle of inventory items, too.
 */
defineProps<{
  points: TimelinePoint[]
}>()
</script>

<template>
  <ol>
    <li
      v-for="(point, index) in points"
      :key="point.key"
      class="relative pl-8"
      :class="index < points.length - 1 ? 'pb-4' : ''"
    >
      <template v-if="index < points.length - 1">
        <span
          class="absolute bottom-[-4px] left-1.5 top-5 w-0.5 bg-primary-200 dark:bg-primary-800"
          aria-hidden="true"
        />
      </template>
      <span
        class="absolute left-0 top-[3px] size-3.5 rounded-full border-3 border-primary-700 dark:border-primary-500"
        :class="point.hollow ? 'bg-background' : 'bg-primary-700 dark:bg-primary-500'"
        aria-hidden="true"
      />
      <p
        v-if="point.caption"
        class="leading-5"
        :class="UI_LABEL_STYLE"
      >
        {{ point.caption }}
      </p>
      <p class="font-semibold leading-5">
        {{ point.title }}
      </p>
      <p
        v-if="point.note"
        class="mt-px text-[13px] text-muted"
      >
        {{ point.note }}
      </p>
      <ul
        v-if="point.entries?.length"
        class="mt-1.5 space-y-1.5"
      >
        <li
          v-for="(entry, entryIndex) in point.entries"
          :key="entryIndex"
          class="flex items-center gap-2"
        >
          <NIcon
            :name="entry.icon"
            class="shrink-0 text-primary-400 dark:text-primary-600"
          />
          <span class="font-medium">{{ entry.label }}</span>
          <span
            v-if="entry.context"
            class="text-muted"
          >({{ entry.context }})</span>
        </li>
      </ul>
    </li>
  </ol>
</template>
