<script setup lang="ts">
import type { InventoryActiveFlag } from '~~/types/inventory'
import type { InventoryClassificationType, InventoryStatusType } from '~~/schemas/inventory/metadata'
import type { DetailSection } from '~/utils/inventory/detailFields'
import { getClassificationBadge, getContainerStatusMeta, type UnplacedNotice } from '~/utils/inventory/container'

/*
 * The top panel of an inventory details page: head with icon, name, classification and status,
 * the active flags, then the sections of fields at reading size, and description and notes as
 * paragraphs. What each entity lists is decided by its page; the layout is the same everywhere.
 * An unplaced thing explains itself under the section titled "Location". The default slot adds
 * further groups after the sections, `#badges` further badges beside the title.
 */
const props = defineProps<{
  title: string
  subtitle?: string
  /* Icon of the entity's type, shown in the tile beside the title. */
  icon: string
  classification?: InventoryClassificationType | null
  status?: InventoryStatusType
  activeFlags?: InventoryActiveFlag[] | null
  sections: DetailSection[]
  unplacedNotice?: UnplacedNotice | null
  description?: string | null
  notes?: string | null
}>()

const statusMeta = computed(() => props.status ? getContainerStatusMeta(props.status) : null)

const NOTE_TONES = {
  warning: 'text-amber-800 dark:text-amber-300',
  danger: 'text-red-700 dark:text-red-300'
}
</script>

<template>
  <CardPanel
    :title="title"
    :subtitle="subtitle"
  >
    <template #icon>
      <span
        class="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
        aria-hidden="true"
      >
        <NIcon
          :name="icon"
          class="text-2xl"
        />
      </span>
    </template>

    <template #aside>
      <div class="flex flex-wrap items-center gap-2">
        <NBadge
          v-if="classification !== undefined"
          :label="classification ?? 'Uncategorized'"
          :badge="classification ? getClassificationBadge(classification) : 'soft-gray'"
        />
        <NBadge
          v-if="statusMeta"
          :label="statusMeta.label"
          :icon="statusMeta.icon"
          :badge="statusMeta.badge"
        />
        <slot name="badges" />
      </div>
    </template>

    <div
      v-if="activeFlags?.length"
      class="flex flex-wrap items-center gap-2"
    >
      <span :class="UI_LABEL_STYLE">Active flags</span>
      <BadgesInventoryFlag
        v-for="flag in activeFlags"
        :key="flag.kind"
        :flag="flag.kind"
        :comment="flag.comment"
      />
    </div>

    <div class="flex flex-col gap-8">
      <TableFactGroup
        v-for="section in sections"
        :key="section.title"
        :title="section.title"
      >
        <div
          class="mt-4 grid gap-y-5"
          :class="section.prominent
            ? 'grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-x-4'
            : 'grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-x-8'"
        >
          <CardField
            v-for="field in section.fields"
            :key="field.label"
            :label="field.label"
            :icon="field.icon"
            :value="field.value"
            :prominent="section.prominent"
          >
            <NuxtLink
              v-if="field.to && field.value"
              :to="field.to"
              class="text-primary-700 hover:underline dark:text-primary-300"
            >
              {{ field.value }}
            </NuxtLink>
            <template v-else-if="field.note">
              {{ field.value }}
              <span
                class="ml-2 inline-flex items-center gap-1 text-sm font-semibold"
                :class="NOTE_TONES[field.note.tone]"
              >
                <NIcon
                  name="i-lucide-triangle-alert"
                  aria-hidden="true"
                />
                {{ field.note.text }}
              </span>
            </template>
          </CardField>
        </div>
        <NAlert
          v-if="section.title === 'Location' && unplacedNotice"
          :alert="unplacedNotice.alert"
          :title="unplacedNotice.title"
          :icon="unplacedNotice.icon"
          class="mt-5"
        >
          <p class="text-sm">
            {{ unplacedNotice.text }}
          </p>
        </NAlert>
      </TableFactGroup>

      <!-- Whatever else an entity lists, e.g. its capacity: wrap it in a `TableFactGroup`. -->
      <slot />

      <TableFactGroup
        v-if="description"
        title="Description"
      >
        <p class="mt-3 max-w-prose whitespace-pre-line text-lg leading-relaxed">
          {{ description }}
        </p>
      </TableFactGroup>

      <TableFactGroup
        v-if="notes"
        title="Notes"
      >
        <p class="mt-3 max-w-prose whitespace-pre-line text-base leading-relaxed">
          {{ notes }}
        </p>
      </TableFactGroup>
    </div>
  </CardPanel>
</template>
