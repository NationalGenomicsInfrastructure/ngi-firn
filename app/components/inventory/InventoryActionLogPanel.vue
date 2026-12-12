<script setup lang="ts">
import type { SerializedUserRef } from '~~/types/auth'
import type { InventoryActionChangeRecord } from '~~/types/inventory'
import type { InventoryActionType, InventoryFlagType } from '~~/schemas/inventory/metadata'
import { getActionTypeMeta } from '~/utils/inventory/actionLog'
import { formatDate } from '~/utils/dates/formatting'

/*
 * Expanded row of an action log: what was done and the note on the left, the changed fields on the
 * right. A log entry has no page of its own, so there is no link.
 */
const props = defineProps<{
  entry: {
    actionType: InventoryActionType
    user: SerializedUserRef
    timestamp: string
    flag: InventoryFlagType | null
    notes: string | null
    changes: InventoryActionChangeRecord[]
  }
}>()

const meta = computed(() => getActionTypeMeta(props.entry.actionType))
</script>

<template>
  <TableExpandedPanel>
    <div class="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div class="space-y-3">
        <div class="flex items-center gap-3">
          <span
            class="flex size-11 shrink-0 p-1 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
            aria-hidden="true"
          >
            <NIcon
              :name="meta.icon"
              class="text-2xl"
            />
          </span>
          <div class="min-w-0">
            <h3 class="text-xl font-semibold">
              {{ meta.label }}
            </h3>
            <p class="text-muted">
              {{ entry.user.name }} · {{ formatDate(entry.timestamp, { time: true, includeWeekday: true }) }}
            </p>
          </div>
        </div>
        <BadgesInventoryFlag
          v-if="entry.flag"
          :flag="entry.flag"
        />
        <p v-if="entry.notes">
          {{ entry.notes }}
        </p>
      </div>

      <TableFactGroup title="Changes">
        <div
          v-if="entry.changes.length"
          class="space-y-2 pt-2"
        >
          <InventoryChangeRecord
            v-for="(change, index) in entry.changes"
            :key="`${change.field}-${index}`"
            :change="change"
          />
        </div>
        <p
          v-else
          class="pt-2 text-muted"
        >
          No field changes were recorded for this action.
        </p>
      </TableFactGroup>
    </div>
  </TableExpandedPanel>
</template>
