/*
 * Unit tests for the plate label parser (pure function, no database access).
 */
import { describe, expect, it } from 'vitest'

import { parsePlateLabel } from '../../schemas/inventory/plateLabel'

describe('parsePlateLabel', () => {
  it('reads the project and plate number', () => {
    expect(parsePlateLabel('P12345P1')).toEqual({ projectId: 'P12345', plateNumber: 1 })
    expect(parsePlateLabel('P123P999')).toEqual({ projectId: 'P123', plateNumber: 999 })
    expect(parsePlateLabel('P123456P12')).toEqual({ projectId: 'P123456', plateNumber: 12 })
  })

  it('ignores case and surrounding whitespace, and returns the project upper-case', () => {
    expect(parsePlateLabel(' p12345p2 ')).toEqual({ projectId: 'P12345', plateNumber: 2 })
  })

  it('rejects anything else', () => {
    for (const label of ['P12P1', 'P1234567P1', 'P12345P', 'P12345P1000', 'P12345', 'XP12345P1', 'P12345P1X', 'fi7k2m9xq4c', '']) {
      expect(parsePlateLabel(label), label).toBeNull()
    }
  })
})
