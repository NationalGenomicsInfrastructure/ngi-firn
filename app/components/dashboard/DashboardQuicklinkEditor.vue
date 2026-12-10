<script setup lang="ts">
import { toTypedSchema } from '@vee-validate/zod'
import { QUICKLINKS_MAX, quicklinkIconSchema, quicklinkSchema, type Quicklink, type QuicklinkIcon } from '~~/schemas/dashboard'
import { focusFirstFormFieldError } from '~/utils/inventory/room'

/* Edits the list of quicklinks. Nothing is saved here: the page saves the list it holds. */
const props = defineProps<{
  quicklinks: Quicklink[]
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:quicklinks': [quicklinks: Quicklink[]]
}>()

const EMPTY_LINK = { label: '', url: '', icon: 'i-lucide-link' as QuicklinkIcon }

const { handleSubmit, validate, errors, resetForm, values, setFieldValue } = useForm({
  validationSchema: toTypedSchema(quicklinkSchema.omit({ id: true })),
  initialValues: { ...EMPTY_LINK }
})

/* The link the form is changing; null while it adds a new one. */
const editingId = ref<string | null>(null)

const isFull = computed(() => !editingId.value && props.quicklinks.length >= QUICKLINKS_MAX)

function clearForm() {
  editingId.value = null
  resetForm({ values: { ...EMPTY_LINK } })
}

const onSubmit = handleSubmit((link) => {
  const id = editingId.value
  emit('update:quicklinks', id
    ? props.quicklinks.map(existing => existing.id === id ? { ...link, id } : existing)
    : [...props.quicklinks, { ...link, id: crypto.randomUUID() }])
  clearForm()
})

async function onValidating() {
  await validate()
  await focusFirstFormFieldError(errors.value)
  onSubmit()
}

function edit(link: Quicklink) {
  editingId.value = link.id
  resetForm({ values: { label: link.label, url: link.url, icon: link.icon } })
}

function remove(id: string) {
  emit('update:quicklinks', props.quicklinks.filter(link => link.id !== id))
}

function move(index: number, offset: -1 | 1) {
  const reordered = [...props.quicklinks]
  const [moved] = reordered.splice(index, 1)
  if (!moved) return
  reordered.splice(index + offset, 0, moved)
  emit('update:quicklinks', reordered)
}

// The edited link can disappear, by removing it or by discarding the page's changes.
watch(() => props.quicklinks, (quicklinks) => {
  if (editingId.value && !quicklinks.some(link => link.id === editingId.value)) clearForm()
})

function iconName(icon: string): string {
  return icon.replace('i-lucide-', '').replaceAll('-', ' ')
}
</script>

<template>
  <div class="space-y-4">
    <ol
      v-if="quicklinks.length"
      class="space-y-2"
    >
      <li
        v-for="(link, index) in quicklinks"
        :key="link.id"
        class="flex items-center gap-3 rounded-md border border-muted p-3"
      >
        <NIcon
          :name="link.icon"
          class="shrink-0 text-xl text-primary-700 dark:text-primary-400"
        />
        <div class="min-w-0 flex-1">
          <p class="font-semibold break-words">
            {{ link.label }}
          </p>
          <p class="truncate text-sm text-muted">
            {{ link.url }}
          </p>
        </div>
        <div class="flex gap-1">
          <NButton
            icon
            btn="soft-gray hover:outline-gray"
            label="i-lucide-arrow-up"
            :aria-label="`Move ${link.label} up`"
            :disabled="disabled || index === 0"
            @click="move(index, -1)"
          />
          <NButton
            icon
            btn="soft-gray hover:outline-gray"
            label="i-lucide-arrow-down"
            :aria-label="`Move ${link.label} down`"
            :disabled="disabled || index === quicklinks.length - 1"
            @click="move(index, 1)"
          />
          <NButton
            icon
            btn="soft-gray hover:outline-gray"
            label="i-lucide-pencil"
            :aria-label="`Edit ${link.label}`"
            :disabled="disabled"
            @click="edit(link)"
          />
          <NButton
            icon
            btn="soft-gray hover:outline-error"
            label="i-lucide-trash-2"
            :aria-label="`Remove ${link.label}`"
            :disabled="disabled"
            @click="remove(link.id)"
          />
        </div>
      </li>
    </ol>

    <form
      class="space-y-3 rounded-md border border-dashed border-muted p-4"
      @submit.prevent="onValidating()"
    >
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <NFormField
          name="label"
          label="Name"
          :una="{ formLabel: UI_LABEL_STYLE }"
        >
          <NInput placeholder="Incoming items" />
        </NFormField>
        <NFormField
          name="url"
          label="Address"
          :una="{ formLabel: UI_LABEL_STYLE }"
        >
          <NInput placeholder="https://… or /inventory/items/incoming" />
        </NFormField>
      </div>

      <fieldset>
        <legend :class="UI_LABEL_STYLE">
          Icon
        </legend>
        <div class="mt-1 flex flex-wrap gap-1">
          <NButton
            v-for="icon in quicklinkIconSchema.options"
            :key="icon"
            icon
            :btn="values.icon === icon ? 'solid-primary' : 'outline-gray'"
            :label="icon"
            :aria-label="iconName(icon)"
            :aria-pressed="values.icon === icon"
            @click="setFieldValue('icon', icon)"
          />
        </div>
      </fieldset>

      <div class="flex flex-wrap items-center justify-end gap-2">
        <p
          v-if="isFull"
          class="mr-auto text-sm text-muted"
        >
          You have reached the limit of {{ QUICKLINKS_MAX }} quicklinks.
        </p>
        <NButton
          v-if="editingId"
          btn="ghost-gray"
          label="Cancel"
          @click="clearForm"
        />
        <NButton
          type="submit"
          btn="soft-primary hover:outline-primary"
          :leading="editingId ? 'i-lucide-check' : 'i-lucide-plus'"
          :label="editingId ? 'Update link' : 'Add link'"
          :disabled="disabled || isFull"
        />
      </div>
    </form>
  </div>
</template>
