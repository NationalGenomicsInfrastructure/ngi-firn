/*
 * Unit tests for the batch naming util (pure functions, no database access).
 */
import { describe, expect, it } from 'vitest'

import { formatSequenceValue, generateBatchNames, resolveBatchNumberingFromSelect } from '../../app/utils/inventory/batchNames'

describe('generateBatchNames', () => {
  it('numbers a prefix from 1', () => {
    expect(generateBatchNames({ prefix: 'P12345P', numbering: 'number', start: 1, count: 5 }))
      .toEqual(['P12345P1', 'P12345P2', 'P12345P3', 'P12345P4', 'P12345P5'])
  })

  it('starts at the given value', () => {
    expect(generateBatchNames({ prefix: 'Plate ', numbering: 'number', start: 8, count: 3 }))
      .toEqual(['Plate 8', 'Plate 9', 'Plate 10'])
  })

  it('pads to two digits, or to the widest value', () => {
    expect(generateBatchNames({ prefix: 'P', numbering: 'number-padded', start: 1, count: 3 }))
      .toEqual(['P01', 'P02', 'P03'])
    expect(generateBatchNames({ prefix: 'P', numbering: 'number-padded', start: 8, count: 5 }))
      .toEqual(['P08', 'P09', 'P10', 'P11', 'P12'])
    expect(generateBatchNames({ prefix: 'P', numbering: 'number-padded', start: 98, count: 3 }))
      .toEqual(['P098', 'P099', 'P100'])
  })

  it('counts letters, rolling over from z to aa', () => {
    expect(generateBatchNames({ prefix: 'R-', numbering: 'letter-lower', start: 25, count: 4 }))
      .toEqual(['R-y', 'R-z', 'R-aa', 'R-ab'])
  })

  it('upper-cases letters on request', () => {
    expect(generateBatchNames({ prefix: '', numbering: 'letter-upper', start: 1, count: 3 }))
      .toEqual(['A', 'B', 'C'])
  })

  it('returns nothing for a count of zero', () => {
    expect(generateBatchNames({ prefix: 'P', numbering: 'number', start: 1, count: 0 })).toEqual([])
  })
})

describe('formatSequenceValue', () => {
  it('rolls letters over like spreadsheet columns', () => {
    expect(formatSequenceValue(26, 'letter-lower')).toBe('z')
    expect(formatSequenceValue(27, 'letter-lower')).toBe('aa')
    expect(formatSequenceValue(52, 'letter-upper')).toBe('AZ')
    expect(formatSequenceValue(53, 'letter-upper')).toBe('BA')
  })
})

describe('resolveBatchNumberingFromSelect', () => {
  it('accepts a plain value or a select item', () => {
    expect(resolveBatchNumberingFromSelect('letter-upper')).toBe('letter-upper')
    expect(resolveBatchNumberingFromSelect({ value: 'number-padded' })).toBe('number-padded')
    expect(resolveBatchNumberingFromSelect('roman')).toBeNull()
  })
})
