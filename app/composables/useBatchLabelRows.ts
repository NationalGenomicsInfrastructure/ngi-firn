import type { Ref } from 'vue'
import { normalizeBarcode } from '~~/schemas/inventory/barcode'

/*
 * The rows of a batch whose items are named and labelled one by one.
 * *****************************************************************
 *
 * Shared by the item stepper (Names step) and the lab registration page. The caller owns the rows;
 * this adds what both need around them: the entries to send, duplicate detection and taking a
 * scanned label. `scanned` rows hold a label read from the item itself.
 */
export type BatchRow = { name: string, barcode: string, scanned: boolean }

export type ScanOutcome = 'added' | 'duplicate' | 'full'

export function useBatchLabelRows(
  rows: Ref<BatchRow[]>,
  /* The barcode a row will be registered with; defaults to its own. The stepper can use the name instead. */
  barcodeOf: (row: BatchRow) => string = row => row.barcode
) {
  const entries = computed(() => rows.value.map(row => ({
    name: row.name.trim(),
    barcode: barcodeOf(row).trim() || undefined
  })))

  const duplicateBarcodes = computed(() => {
    const seen = new Set<string>()
    const duplicates = new Set<string>()
    for (const entry of entries.value) {
      const key = normalizeBarcode(entry.barcode ?? '')
      if (key) (seen.has(key) ? duplicates : seen).add(key)
    }
    return duplicates
  })

  const scannedCount = computed(() => rows.value.filter(row => row.scanned).length)

  function isDuplicateBarcode(row: BatchRow): boolean {
    const key = normalizeBarcode(barcodeOf(row))
    return key.length > 0 && duplicateBarcodes.value.has(key)
  }

  /*
   * A scanned label becomes a row's name and barcode; `raw` keeps its case, e.g. P12345P1. It fills
   * the next row not scanned yet, or with `append` a new row, so the list grows with the scans.
   */
  function addScanned(code: string, raw: string, options: { append?: boolean } = {}): ScanOutcome {
    if (rows.value.some(row => normalizeBarcode(barcodeOf(row)) === code)) return 'duplicate'
    const row = options.append ? undefined : rows.value.find(candidate => !candidate.scanned)
    if (!row && !options.append) return 'full'
    if (row) {
      row.name = raw
      row.barcode = raw
      row.scanned = true
    }
    else {
      rows.value.push({ name: raw, barcode: raw, scanned: true })
    }
    return 'added'
  }

  return { entries, duplicateBarcodes, scannedCount, isDuplicateBarcode, addScanned }
}
