<script setup lang="ts">
import { DateTime } from 'luxon'
import { useQuery as useQueryColada } from '@pinia/colada'
import type { ExpiryCandidate } from '~~/types/inventory'
import { DEFAULT_CLOSED_FOR_DAYS, MAX_CLOSED_FOR_DAYS } from '~~/schemas/inventory/items'
import { alterItem as useAlterItemsMutation } from '~/utils/mutations/inventory/items'
import { createTask as useCreateTaskMutation } from '~/utils/mutations/tasks/tasks'
import { addTaskSteps as useAddTaskStepsMutation } from '~/utils/mutations/tasks/steps'
import { expiryCandidatesQuery } from '~/utils/queries/inventory/items'
import { itemsWithOpenStepsQuery } from '~/utils/queries/tasks/tasks'
import { alterationSteps } from '~/utils/tasks/planning'
import { formatDate } from '~/utils/dates/formatting'

/*
 * Helps finding items that should be marked expired: the server lists those past their expiry date
 * and those whose projects have all been closed for a while; the user picks, and the dialog marks
 * them expired in one batch. Optionally it also plans a disposal task (one step per item).
 */

const DATE_FORMAT = 'yyyy-MM-dd'

const isOpen = ref(false)
const closedForDays = ref(DEFAULT_CLOSED_FOR_DAYS)
const closedBefore = ref(DateTime.now().minus({ days: DEFAULT_CLOSED_FOR_DAYS }).toFormat(DATE_FORMAT))
const selected = ref<Set<string>>(new Set())
const createDisposalTask = ref(false)
const taskTitle = ref('')

// Query only while open, so the page does not scan every item and project for nothing.
const { state, asyncStatus } = useQueryColada(() => ({
  ...expiryCandidatesQuery(closedForDays.value),
  enabled: isOpen.value
}))
const { state: assignedState } = useQueryColada(() => ({
  ...itemsWithOpenStepsQuery(['dispose', 'consign']),
  enabled: isOpen.value
}))

const candidates = computed(() => state.value.status === 'success' ? state.value.data : undefined)
const isLoading = computed(() => asyncStatus.value === 'loading' && !candidates.value)
const errorMessage = computed(() => state.value.status === 'error' ? state.value.error?.message : undefined)
const assignedSlugs = computed(() => new Set(assignedState.value.status === 'success' ? assignedState.value.data : []))

const sections = computed(() => [
  {
    key: 'past',
    title: 'Past expiry date',
    icon: 'i-lucide-calendar-x',
    criterion: 'Criterion 1 · Expiry date',
    rule: 'The item has an explicit expiry date before today.',
    empty: 'No item is past its expiry date.',
    entries: candidates.value?.pastExpiry ?? []
  },
  {
    key: 'closed',
    title: 'Projects closed',
    icon: 'i-lucide-folder-check',
    criterion: 'Criterion 2 · Projects closed for at least',
    rule: 'The item is linked to projects, and every one of them has been closed for the period below. Items already listed under the expiry date are not repeated.',
    empty: 'No further item belongs only to long-closed projects.',
    entries: candidates.value?.projectsClosed ?? []
  }
])
const allEntries = computed(() => sections.value.flatMap(section => section.entries))
const count = computed(() => selected.value.size)

// Keep the selection to items still offered (the period changed, or items were altered meanwhile).
watch(allEntries, (entries) => {
  const offered = new Set(entries.map(entry => entry.item.slug))
  const kept = [...selected.value].filter(slug => offered.has(slug))
  if (kept.length !== selected.value.size) selected.value = new Set(kept)
})

watch(isOpen, (open) => {
  if (!open) return
  selected.value = new Set()
  createDisposalTask.value = false
  taskTitle.value = `Dispose expired items – ${DateTime.now().toFormat(DATE_FORMAT)}`
})

function onPeriod(days: number) {
  closedForDays.value = days
}

function toggle(slug: string, checked: unknown) {
  const next = new Set(selected.value)
  if (checked === true) next.add(slug)
  else next.delete(slug)
  selected.value = next
}

function sectionPicked(entries: ExpiryCandidate[]): number {
  return entries.filter(entry => selected.value.has(entry.item.slug)).length
}

function sectionState(entries: ExpiryCandidate[]): boolean | 'indeterminate' {
  const picked = entries.filter(entry => selected.value.has(entry.item.slug)).length
  if (picked === 0) return false
  return picked === entries.length ? true : 'indeterminate'
}

function toggleSection(entries: ExpiryCandidate[], checked: unknown) {
  const next = new Set(selected.value)
  for (const entry of entries) {
    if (checked === true) next.add(entry.item.slug)
    else next.delete(entry.item.slug)
  }
  selected.value = next
}

function reasonText(entry: ExpiryCandidate): string {
  const parts: string[] = []
  if (entry.reasons.includes('past_expiry_date')) parts.push(`expired ${formatDate(entry.item.expiryDate ?? undefined)}`)
  if (entry.reasons.includes('projects_closed')) parts.push(`projects closed since ${formatDate(entry.closedSince ?? undefined)}`)
  return parts.join(' · ')
}

// Each item's log entry says why it was marked, so the audit trail needs no other source.
function logCommentFor(entry: ExpiryCandidate): string {
  const parts: string[] = []
  if (entry.reasons.includes('past_expiry_date')) parts.push(`Past its expiry date (${entry.item.expiryDate})`)
  if (entry.reasons.includes('projects_closed')) parts.push(`All projects closed since ${entry.closedSince}`)
  return `Marked expired from the expiry review: ${parts.join('; ')}.`
}

const { mutateAsync: alterItemsAsync, isLoading: isAltering } = useAlterItemsMutation()
const { mutateAsync: createTaskAsync, isLoading: isCreatingTask } = useCreateTaskMutation()
const { mutateAsync: addStepsAsync, isLoading: isAddingSteps } = useAddTaskStepsMutation()
const { showWarning } = useFirnToast()
const isWorking = computed(() => isAltering.value || isCreatingTask.value || isAddingSteps.value)

async function handleConfirm() {
  const picked = allEntries.value.filter(entry => selected.value.has(entry.item.slug))
  if (picked.length === 0) return

  // One call per distinct reason text, so every item's log entry names its own reason.
  const slugsByComment = new Map<string, string[]>()
  for (const entry of picked) {
    const comment = logCommentFor(entry)
    slugsByComment.set(comment, [...(slugsByComment.get(comment) ?? []), entry.item.slug])
  }

  try {
    for (const [logComment, itemSlug] of slugsByComment) {
      await alterItemsAsync({ itemSlug, performedAction: 'mark_expired', logComment })
    }
  }
  catch {
    // The mutation surfaces the failure via a toast; keep the dialog open.
    return
  }

  selected.value = new Set()
  if (!createDisposalTask.value) {
    isOpen.value = false
    return
  }

  try {
    const task = await createTaskAsync({
      title: taskTitle.value.trim() || 'Dispose expired items',
      description: 'Disposal of items marked expired in the expiry review.'
    })
    isOpen.value = false
    await addStepsAsync({
      taskSlug: task.slug,
      steps: alterationSteps('dispose', 'item', picked.map(entry => entry.item.slug), '')
    })
  }
  catch {
    // Items are already expired; the mutation toast names what failed. Say what state we are in.
    showWarning(
      'The items were marked expired, but the disposal task or its steps could not be created completely.',
      'Disposal task incomplete'
    )
  }
}
</script>

<template>
  <NDrawer
    v-model:open="isOpen"
    direction="right"
    scrollable
  >
    <NDrawerTrigger as-child>
      <NButton
        label="Review for expiry"
        size="sm"
        btn="soft-primary hover:outline-primary"
        leading="i-lucide-hourglass"
      />
    </NDrawerTrigger>

    <NDrawerContent class="!w-[80vw] !max-w-[80vw]">
      <NDrawerHeader>
        <div class="flex items-center gap-3.5">
          <span
            class="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-primary-700 text-white dark:bg-primary-600"
            aria-hidden="true"
          >
            <NIcon
              name="i-lucide-hourglass"
              class="text-2xl"
            />
          </span>
          <div class="min-w-0">
            <NDrawerTitle>Review items for expiry</NDrawerTitle>
            <NDrawerDescription>
              Find items that should be marked expired and update them in one go.
            </NDrawerDescription>
          </div>
        </div>
      </NDrawerHeader>

      <div class="w-full space-y-6 overflow-y-auto px-4 pb-4 sm:px-6">
        <NAlert
          v-if="errorMessage"
          alert="soft-error"
          title="Candidates could not be loaded"
          :description="errorMessage"
          icon
        />

        <div class="grid grid-cols-1 gap-x-8 gap-y-8 lg:grid-cols-2">
          <section
            v-for="section in sections"
            :key="section.key"
            class="min-w-0 space-y-4"
          >
            <PageSectionHeading
              :title="section.title"
              :icon="section.icon"
              as="h3"
              variant="section"
            >
              <template #badge>
                <span class="rounded-full bg-primary-50 px-2.5 py-0.5 text-sm font-semibold text-primary-700 dark:bg-primary-900 dark:text-primary-200">
                  {{ isLoading ? '…' : section.entries.length }}
                </span>
              </template>
            </PageSectionHeading>

            <!-- The criterion: what puts an item on this list -->
            <div
              class="rounded-[10px] bg-muted/40 p-4"
              :class="UI_ACCENT_EDGE_SM"
            >
              <p :class="UI_LABEL_STYLE">
                {{ section.criterion }}
              </p>
              <p class="mt-1 text-sm text-muted">
                {{ section.rule }}
              </p>
              <div
                v-if="section.key === 'closed'"
                class="mt-4"
              >
                <FormFieldDatePeriod
                  v-model="closedBefore"
                  direction="past"
                  :min-days="1"
                  :max-days="MAX_CLOSED_FOR_DAYS"
                  :default-days="DEFAULT_CLOSED_FOR_DAYS"
                  @update:period="onPeriod"
                />
              </div>
            </div>

            <!-- Results -->
            <div>
              <div class="flex items-center gap-2 border-b border-primary-400 pb-1.5 dark:border-primary-800">
                <NCheckbox
                  :model-value="sectionState(section.entries)"
                  :disabled="section.entries.length === 0"
                  :aria-label="`Select all: ${section.title}`"
                  @update:model-value="toggleSection(section.entries, $event)"
                />
                <h4
                  class="flex-1"
                  :class="UI_LABEL_STYLE"
                >
                  Select all
                </h4>
                <span class="text-xs text-muted">
                  {{ sectionPicked(section.entries) }} of {{ section.entries.length }} selected
                </span>
              </div>

              <p
                v-if="isLoading"
                class="pt-3 text-sm text-muted"
              >
                Looking for items…
              </p>
              <p
                v-else-if="section.entries.length === 0"
                class="pt-3 text-sm text-muted"
              >
                {{ section.empty }}
              </p>
              <ul
                v-else
                class="divide-y divide-muted"
              >
                <li
                  v-for="entry in section.entries"
                  :key="entry.item.slug"
                  class="flex items-start gap-3 px-1 py-2.5 transition-colors"
                  :class="selected.has(entry.item.slug) ? 'bg-primary-50 dark:bg-primary-950' : ''"
                >
                  <NCheckbox
                    class="mt-0.5"
                    :model-value="selected.has(entry.item.slug)"
                    :aria-label="`Select ${entry.item.name}`"
                    @update:model-value="toggle(entry.item.slug, $event)"
                  />
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-semibold text-primary-700 dark:text-primary-400">
                      {{ entry.item.name }}
                    </p>
                    <p class="text-xs text-muted">
                      {{ reasonText(entry) }}
                      <template v-if="entry.item.parentRef">
                        · in {{ entry.item.parentRef.name }}
                      </template>
                    </p>
                    <p
                      v-if="entry.item.projectRefs?.length"
                      class="truncate text-xs text-muted"
                    >
                      {{ entry.item.projectRefs.map(ref => ref.name).join(', ') }}
                    </p>
                  </div>
                  <NBadge
                    v-if="assignedSlugs.has(entry.item.slug)"
                    badge="soft-gray"
                    label="In a task"
                    size="xs"
                  />
                </li>
              </ul>
            </div>
          </section>
        </div>

        <p
          v-if="candidates && candidates.heldCount > 0"
          class="text-xs text-muted"
        >
          {{ candidates.heldCount }} more item{{ candidates.heldCount === 1 ? ' is' : 's are' }} held by
          active task work and cannot be changed now.
        </p>

        <!-- Optional follow-up -->
        <CardAccent edge="sm">
          <div class="flex items-center gap-3">
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
              aria-hidden="true"
            >
              <NIcon
                name="i-lucide-trash-2"
                class="text-xl"
              />
            </span>
            <div class="min-w-0 flex-1">
              <NLabel
                for="createDisposalTask"
                class="text-sm font-semibold"
              >
                Also create a task with disposal steps
              </NLabel>
              <p class="text-xs text-muted">
                One dispose step per selected item, planned in a new draft task.
              </p>
            </div>
            <NSwitch
              id="createDisposalTask"
              v-model="createDisposalTask"
            />
          </div>
          <NFormField
            v-if="createDisposalTask"
            name="taskTitle"
            label="Task title"
            class="mt-4"
            :una="{ formLabel: UI_LABEL_STYLE }"
          >
            <NInput v-model="taskTitle" />
          </NFormField>
        </CardAccent>
      </div>

      <NDrawerFooter>
        <div class="flex flex-col flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
          <NDrawerClose as-child>
            <NButton
              label="Cancel"
              btn="soft-gray hover:outline-gray"
              leading="i-lucide-x"
            />
          </NDrawerClose>
          <NButton
            :label="createDisposalTask
              ? `Mark ${count} expired and create task`
              : `Mark ${count} item${count === 1 ? '' : 's'} expired`"
            btn="soft-success hover:outline-success"
            trailing="i-lucide-check"
            :disabled="count === 0 || (createDisposalTask && !taskTitle.trim())"
            :loading="isWorking"
            @click="handleConfirm"
          />
        </div>
      </NDrawerFooter>
    </NDrawerContent>
  </NDrawer>
</template>
