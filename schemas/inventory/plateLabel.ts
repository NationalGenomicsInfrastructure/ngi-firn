/*
 * Plate labels issued by the lab's LIMS, e.g. "P12345P1": the project ID (P + 3 to 6 digits)
 * followed by the number of the plate within that project (P + 1 to 3 digits).
 *
 * Only a convenience for the lab registration page, which presets the item type and the project
 * link from it. The convention is soft: a label that does not match is still a valid barcode, and
 * the server stays the authority on uniqueness and on whether the project exists.
 */
const PLATE_LABEL_PATTERN = /^P(\d{3,6})P(\d{1,3})$/i

export interface PlateLabel {
  /* Upper-case project ID as stored in the projects database, e.g. "P12345". */
  projectId: string
  plateNumber: number
}

/* The project and plate number encoded in a label, or null when it is not a plate label. */
export function parsePlateLabel(raw: string): PlateLabel | null {
  const match = PLATE_LABEL_PATTERN.exec(raw.trim())
  if (!match) return null
  return { projectId: `P${match[1]}`, plateNumber: Number(match[2]) }
}
