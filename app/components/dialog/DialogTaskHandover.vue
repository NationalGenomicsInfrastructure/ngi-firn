<script setup lang="ts">
import type { DisplayTask, DisplayTaskActivation } from '~~/types/productivity'
import { handoverActivation } from '~/utils/mutations/tasks/activations'

/* Pass activated work to a colleague. Its holds stay in place. */

const props = defineProps<{
  task: DisplayTask
  activation: DisplayTaskActivation
  blocked: boolean
}>()

const isOpen = ref(false)
const recipient = ref<string | null>(null)
const acknowledged = ref(false)

/* The task's owner and responsible users; the server decides whether the chosen one may take over. */
const candidates = computed(() => {
  const owner = props.task.managingOwner.kind === 'user' ? [props.task.managingOwner.user] : []
  const byId = new Map([...owner, ...props.task.responsibleUsers].map(user => [user.firnId, user]))
  byId.delete(props.activation.executor.firnId)
  return [...byId.values()].map(user => ({ value: user.firnId, label: user.name, icon: 'i-lucide-user' }))
})

function onOpenChange(open: boolean) {
  isOpen.value = open
  recipient.value = null
  acknowledged.value = false
}

const { handoverActivationAsync, isLoading } = handoverActivation()
const operationIdFor = useOperationId()

async function handover() {
  if (!recipient.value || !acknowledged.value) return
  try {
    const input = {
      taskSlug: props.activation.taskSlug,
      activationId: props.activation.activationId,
      toExecutorFirnId: recipient.value,
      acknowledged: acknowledged.value
    }
    await handoverActivationAsync({ ...input, operationId: operationIdFor(input) })
    onOpenChange(false)
  }
  catch {
    // Already reported. Keep the choice for another try.
  }
}
</script>

<template>
  <NDialog
    :open="isOpen"
    @update:open="onOpenChange"
  >
    <template #header>
      <DialogHeading
        title="Hand over"
        description="Choose who carries out the remaining steps."
        icon="i-lucide-handshake"
      />
    </template>
    <template #trigger>
      <NButton
        label="Hand over"
        size="sm"
        btn="soft-primary hover:outline-primary"
        leading="i-lucide-arrow-right-left"
        :disabled="blocked"
      />
    </template>

    <div class="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
      <TaskChoice
        v-model="recipient"
        :options="candidates"
        label="New executor"
      />
      <NCheckbox
        :model-value="acknowledged"
        label="I have recorded or passed on everything I already did"
        @update:model-value="value => acknowledged = value === true"
      />
    </div>

    <template #footer>
      <div class="flex flex-col-reverse gap-4 sm:flex-row sm:justify-between shrink-0 w-full">
        <NDialogClose>
          <NButton
            label="Go back"
            btn="soft-gray hover:outline-gray"
            leading="i-lucide-arrow-left"
          />
        </NDialogClose>
        <NButton
          label="Hand over"
          btn="solid-primary"
          leading="i-lucide-arrow-right-left"
          :disabled="!recipient || !acknowledged"
          :loading="isLoading"
          @click="handover"
        />
      </div>
    </template>
  </NDialog>
</template>
