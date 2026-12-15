<script setup lang="ts">
import type { InventoryProjectRef } from '~~/types/inventory'
import type { LinkableEntity } from '~/components/dialog/DialogLinkProject.vue'

/*
 * The projects an inventory entity is linked to, in the gray panel below its details panel. The
 * parent owns the queries and the mutation; `unlink` is emitted with the project's id.
 */
defineProps<{
  /* How many projects the entity is linked to; the cards in `projects` may still be loading. */
  count: number
  projects: InventoryProjectRef[]
  unlinking?: boolean
  /* What `DialogLinkProject` links to. */
  linkable: LinkableEntity[]
}>()

defineEmits<{ unlink: [projectId: string] }>()
</script>

<template>
  <section>
    <PageSectionHeading
      title="Projects"
      :meta="count ? `${count} linked` : undefined"
      class="mb-3"
    />
    <CardPanel edge="gray">
      <p
        v-if="!count"
        class="text-muted"
      >
        Not linked to any project.
      </p>
      <div
        v-else
        class="space-y-3"
      >
        <ProjectRefCard
          v-for="project in projects"
          :key="project.projectId"
          :project="project"
          :unlinking="unlinking"
          @unlink="$emit('unlink', project.projectId)"
        />
      </div>
      <template #footer>
        <DialogLinkProject :entities="linkable" />
      </template>
    </CardPanel>
  </section>
</template>
