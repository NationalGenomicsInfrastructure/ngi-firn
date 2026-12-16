import type { DisplayInventoryItem, GridPosition } from '~~/types/inventory'
import type { ItemParentKind, ItemType } from '~~/schemas/inventory/items'
import type { InventoryClassificationType } from '~~/schemas/inventory/metadata'
import type { TemperatureCategory } from '~~/schemas/inventory/temperature'
import { MAX_ITEM_BATCH_SIZE } from '~~/schemas/inventory/items'
import { normalizeBarcode, parseBarcode } from '~~/schemas/inventory/barcode'
import { parsePlateLabel } from '~~/schemas/inventory/plateLabel'
import {
  createItem,
  createItemBatch,
  registerExpectedItem,
  registerExpectedItemBatch
} from '~/utils/mutations/inventory/items'
import { useBatchLabelRows, type BatchRow } from '~/composables/useBatchLabelRows'

/*
 * Lab registration: scan the labels already on new items, answer a few questions, place them.
 * ****************************************************************************************
 *
 * State of the /register page. The labels are the items: every scanned label becomes a row that
 * is both name and barcode, so the number of scans is the batch size. A label that reads like a
 * plate ("P12345P1") presets the item type (plate), classification (Sample), temperature (deep freezer) and the project; both stay changeable. The
 * rules (unique barcodes, free capacity, existing projects) are enforced by the server when the
 * items are created; the checks here only save a round trip.
 */

export type ProjectState
  = | { status: 'none' }
    | { status: 'loading', projectId: string }
    | { status: 'found', projectId: string, name: string }
    | { status: 'missing', projectId: string }
    | { status: 'unavailable', projectId: string }

export type PlacementTarget = { kind: ItemParentKind, slug: string }

export function useLabRegistration() {
  const { showWarning } = useFirnToast()
  const { $trpc } = useNuxtApp()

  const rows = ref<BatchRow[]>([])
  const { entries, duplicateBarcodes } = useBatchLabelRows(rows)

  const category = ref<ItemType | null>(null)
  const classification = ref<InventoryClassificationType | undefined>()
  const temperatureCategory = ref<TemperatureCategory | undefined>()

  const project = ref<ProjectState>({ status: 'none' })
  const target = ref<PlacementTarget | null>(null)
  const notReceived = ref(false)
  const position = ref<GridPosition | null>(null)
  const created = ref<{ items: DisplayInventoryItem[], scattered: boolean } | null>(null)

  const { mutateAsync: createItemAsync, isLoading: isCreatingOne } = createItem()
  const { mutateAsync: registerExpectedItemAsync } = registerExpectedItem()
  const { mutateAsync: createItemBatchAsync, isLoading: isCreatingBatch } = createItemBatch()
  const { mutateAsync: registerExpectedItemBatchAsync, isLoading: isRegisteringBatch } = registerExpectedItemBatch()
  const isSubmitting = computed(() => isCreatingOne.value || isCreatingBatch.value || isRegisteringBatch.value)

  const count = computed(() => rows.value.length)
  const projectIds = computed(() => project.value.status === 'found' ? [project.value.projectId] : [])
  const canSubmit = computed(() =>
    count.value > 0
    && category.value != null
    && duplicateBarcodes.value.size === 0
    && (notReceived.value || target.value != null)
    && project.value.status !== 'loading'
  )

  async function loadProject(projectId: string) {
    project.value = { status: 'loading', projectId }
    try {
      const result = await $trpc.projects.getProject.query({ projectId })
      if (project.value.status !== 'loading' || project.value.projectId !== projectId) return
      if (!result.available) project.value = { status: 'unavailable', projectId }
      else if (!result.data) project.value = { status: 'missing', projectId }
      else project.value = { status: 'found', projectId, name: result.data.project_name }
    }
    catch {
      project.value = { status: 'unavailable', projectId }
    }
  }

  /* Screen a scanned label, then add it. Misreads, Firn labels and known labels never become rows. */
  async function addLabel(code: string, raw: string) {
    const parsed = parseBarcode(raw)
    if (parsed.kind === 'invalid') {
      showWarning(parsed.reason, 'Label not added')
      return
    }
    if (parsed.kind !== 'foreign') {
      showWarning(`"${raw}" is a Firn label. Scan labels that are not in the system yet.`, 'Label not added')
      return
    }
    if (rows.value.length >= MAX_ITEM_BATCH_SIZE) {
      showWarning(`At most ${MAX_ITEM_BATCH_SIZE} items can be registered at once.`, 'List is full')
      return
    }

    const plate = parsePlateLabel(raw)
    if (plate && project.value.status !== 'none' && project.value.projectId !== plate.projectId) {
      showWarning(`"${raw}" belongs to ${plate.projectId}, the others to ${project.value.projectId}. Register one project at a time.`, 'Different project')
      return
    }

    let known: Awaited<ReturnType<typeof $trpc.inventory.barcodes.lookupBarcode.query>> = null
    try {
      known = await $trpc.inventory.barcodes.lookupBarcode.query({ code })
    }
    catch {
      // The server checks again when registering; do not block the scan on a failed probe.
    }
    if (known) {
      showWarning(`"${raw}" is already in the system.`, 'Label already registered')
      return
    }

    const key = normalizeBarcode(raw)
    if (rows.value.some(row => normalizeBarcode(row.barcode) === key)) {
      showWarning(`"${raw}" is already in the list.`, 'Label already scanned')
      return
    }
    rows.value.push({ name: raw, barcode: raw, scanned: true })

    if (plate) {
      // Plates from the LIMS are samples kept at -80 °C. Only fill what the user has not chosen.
      if (category.value == null) category.value = 'plate'
      if (classification.value == null) classification.value = 'Sample'
      if (temperatureCategory.value == null) temperatureCategory.value = 'deep_freezer'
      if (project.value.status === 'none') await loadProject(plate.projectId)
    }
  }

  function removeRow(index: number) {
    rows.value.splice(index, 1)
    // The project was only recognised from labels: without any plate label left it is not implied.
    if (!rows.value.some(row => parsePlateLabel(row.name))) project.value = { status: 'none' }
    position.value = null
  }

  function setTarget(next: PlacementTarget | null) {
    target.value = next
    position.value = null
  }

  async function submit() {
    if (!canSubmit.value || category.value == null) return
    const shared = {
      category: category.value,
      classification: classification.value,
      temperatureCategory: temperatureCategory.value,
      projectIds: projectIds.value
    }
    try {
      if (count.value === 1) {
        const [entry] = entries.value
        const definition = { ...shared, name: entry!.name, barcode: entry!.barcode }
        const item = notReceived.value
          ? await registerExpectedItemAsync(definition)
          : await createItemAsync({ ...definition, parentSlug: target.value!.slug, parentKind: target.value!.kind, position: position.value ?? undefined })
        if (item) created.value = { items: [item], scattered: false }
        return
      }
      created.value = notReceived.value
        ? { items: await registerExpectedItemBatchAsync({ ...shared, entries: entries.value }), scattered: false }
        : await createItemBatchAsync({
            ...shared,
            parentSlug: target.value!.slug,
            parentKind: target.value!.kind,
            startPosition: position.value ?? undefined,
            entries: entries.value
          })
    }
    catch {
      // The mutation has shown the reason; the list and answers stay for another try.
    }
  }

  function reset() {
    rows.value = []
    category.value = null
    classification.value = undefined
    temperatureCategory.value = undefined
    project.value = { status: 'none' }
    target.value = null
    notReceived.value = false
    position.value = null
    created.value = null
  }

  return {
    rows,
    category,
    classification,
    temperatureCategory,
    project,
    target,
    notReceived,
    position,
    created,
    count,
    duplicateBarcodes,
    canSubmit,
    isSubmitting,
    addLabel,
    removeRow,
    setTarget,
    loadProject,
    submit,
    reset
  }
}
