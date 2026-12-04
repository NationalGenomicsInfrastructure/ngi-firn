<script setup lang="ts">
import type { TaskDestinationInput } from '~~/schemas/tasks/common'
import type { DisplayTaskActivationPreviewStep, DisplayTaskStep } from '~~/types/productivity'
import { slotLabel, withStepNumbers } from '~/utils/tasks/steps'

/*
 * One step of an activation preview: whether it can be activated, why not, and the ways out the
 * server offers (issue.resolutions).
 */

const props = defineProps<{
  preview: DisplayTaskActivationPreviewStep
  step: DisplayTaskStep
  numbers: Map<string, number>
  /* Why a step nobody ticked is part of the activation. */
  inclusionNote: string | null
  /* Whether the destination was changed for this activation. */
  overridden: boolean
  leaveOutLabel: string
}>()

const emit = defineEmits<{
  override: [destination: TaskDestinationInput | null]
  leaveOut: []
}>()

const resolutions = computed(() => new Set(props.preview.issues.flatMap(issue => issue.resolutions)))
const suggestedCell = computed(() => props.preview.issues.find(issue => issue.suggestedCell)?.suggestedCell ?? null)

const target = computed(() => props.step.payload.kind === 'inventory' ? props.step.payload : null)
const parent = computed(() => props.preview.destination?.parent.entity ?? null)
const parentKind = computed(() => parent.value?.kind === 'equipment' ? 'equipment' as const : 'container' as const)

const picking = ref<'cell' | 'destination' | null>(null)

function choose(destination: TaskDestinationInput) {
  picking.value = null
  emit('override', destination)
}
</script>

<template>
  <li class="flex items-start gap-3 py-3">
    <NIcon
      :name="preview.issues.length ? 'i-lucide-circle-x' : 'i-lucide-circle-check'"
      class="mt-0.5 text-lg shrink-0"
      :class="preview.issues.length ? 'text-error-600' : 'text-success-600'"
      :aria-label="preview.issues.length ? 'Cannot be activated' : 'Ready'"
    />
    <div class="min-w-0 flex-1 space-y-2">
      <TaskStepLine
        :step="step"
        :number="numbers.get(step.stepId)"
        :destination="preview.destination"
      />
      <p
        v-if="inclusionNote"
        class="text-xs text-muted"
      >
        {{ inclusionNote }}
      </p>
      <p
        v-if="preview.cellPicked"
        class="text-xs text-muted"
      >
        A free cell was picked for this step.
      </p>
      <p
        v-if="overridden"
        class="flex flex-wrap items-center gap-2 text-xs"
      >
        <NBadge
          badge="outline"
          label="Destination changed for this activation"
        />
        <NButton
          type="button"
          size="xs"
          btn="link-gray"
          label="Back to the plan"
          @click="emit('override', null)"
        />
      </p>

      <div
        v-for="(issue, index) in preview.issues"
        :key="`${issue.kind}:${index}`"
        class="space-y-1 text-sm text-error-700 dark:text-error-300"
      >
        <p class="break-words">
          {{ withStepNumbers(issue.message, numbers) }}
        </p>
        <div
          v-if="issue.heldBy"
          class="flex items-center gap-2 text-xs text-muted"
        >
          Held by
          <IndicatorUserAvatar
            :user="issue.heldBy"
            size="2"
          />
        </div>
      </div>

      <div
        v-if="preview.issues.length"
        class="flex flex-wrap gap-2"
      >
        <NButton
          v-if="resolutions.has('chooseCell') && suggestedCell && parent"
          type="button"
          size="xs"
          btn="soft-primary hover:outline-primary"
          :label="`Use ${slotLabel(suggestedCell)}`"
          @click="choose({ kind: parentKind, slug: parent.slug, position: suggestedCell })"
        />
        <NButton
          v-if="resolutions.has('autoCell') && parent"
          type="button"
          size="xs"
          btn="soft-primary hover:outline-primary"
          label="Any free cell"
          @click="choose({ kind: parentKind, slug: parent.slug, position: null })"
        />
        <NButton
          v-if="resolutions.has('chooseCell') && parentKind === 'container'"
          type="button"
          size="xs"
          :btn="picking === 'cell' ? 'soft-primary' : 'outline-gray'"
          label="Pick cell"
          :aria-expanded="picking === 'cell'"
          @click="picking = picking === 'cell' ? null : 'cell'"
        />
        <NButton
          v-if="resolutions.has('chooseDestination') && parent"
          type="button"
          size="xs"
          :btn="picking === 'destination' ? 'soft-primary' : 'outline-gray'"
          label="Other destination"
          :aria-expanded="picking === 'destination'"
          @click="picking = picking === 'destination' ? null : 'destination'"
        />
        <NButton
          v-if="resolutions.has('excludeStep')"
          type="button"
          size="xs"
          btn="soft-gray hover:outline-gray"
          :label="leaveOutLabel"
          @click="emit('leaveOut')"
        />
      </div>

      <TaskDestinationChange
        v-if="picking && target && parent"
        :key="picking"
        :mode="picking"
        :target-kind="target.targetKind"
        :target-slug="target.target.entity.slug"
        :parent="parent"
        @choose="choose"
      />
    </div>
  </li>
</template>
