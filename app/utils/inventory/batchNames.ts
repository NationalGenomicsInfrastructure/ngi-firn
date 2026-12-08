import type { SelectOption } from './equipment'

/*
 * Batch item naming
 * *****************
 *
 * A UI convenience, not a business rule: the item stepper proposes names such as
 * P12345P1…P12345P5 from a prefix, and the user can edit every one before submitting.
 * The server therefore only ever receives an explicit list of names; it never derives
 * them, because the naming convention is only a soft one.
 */
export type BatchNumbering = 'number' | 'number-padded' | 'letter-lower' | 'letter-upper'

export const BATCH_NUMBERING_OPTIONS: SelectOption<BatchNumbering>[] = [
  { value: 'number', label: '1, 2, 3…' },
  { value: 'number-padded', label: '01, 02, 03…' },
  { value: 'letter-lower', label: 'a, b, c…' },
  { value: 'letter-upper', label: 'A, B, C…' }
]

const NUMBERING_VALUES = BATCH_NUMBERING_OPTIONS.map(option => option.value)

export function resolveBatchNumberingFromSelect(value: unknown): BatchNumbering | null {
  const candidate = value && typeof value === 'object' && 'value' in value
    ? (value as { value?: unknown }).value
    : value
  return NUMBERING_VALUES.find(numbering => numbering === candidate) ?? null
}

/* Spreadsheet-style letters for a 1-based position: 1 → a, 26 → z, 27 → aa. */
function toLetters(position: number): string {
  let rest = position
  let letters = ''
  while (rest > 0) {
    const index = (rest - 1) % 26
    letters = String.fromCharCode(97 + index) + letters
    rest = Math.floor((rest - 1) / 26)
  }
  return letters
}

/* The sequence value for a 1-based `position`; `width` is the zero-padding of padded numbers. */
export function formatSequenceValue(position: number, numbering: BatchNumbering, width = 2): string {
  switch (numbering) {
    case 'number-padded':
      return String(position).padStart(width, '0')
    case 'letter-lower':
      return toLetters(position)
    case 'letter-upper':
      return toLetters(position).toUpperCase()
    default:
      return String(position)
  }
}

export interface GenerateBatchNamesOptions {
  prefix: string
  numbering: BatchNumbering
  /* The sequence value of the first name, 1-based. Letters count a=1. */
  start: number
  count: number
}

/* `count` names: the prefix followed by consecutive sequence values from `start`. */
export function generateBatchNames({ prefix, numbering, start, count }: GenerateBatchNamesOptions): string[] {
  const first = Math.max(1, Math.trunc(start) || 1)
  const total = Math.max(0, Math.trunc(count) || 0)
  // Padding follows the widest value so that names sort the way they read.
  const width = Math.max(2, String(first + total - 1).length)
  return Array.from({ length: total }, (_, index) => `${prefix}${formatSequenceValue(first + index, numbering, width)}`)
}
