/* What `InventoryDetailPanel` lists: sections of labelled values, the same for every inventory entity. */
export interface DetailField {
  icon: string
  label: string
  value?: string | null
  /* Renders the value as a link. */
  to?: string | null
  /* A warning after the value, e.g. an expiry date that is near. Colour never stands alone: `text` says it. */
  note?: { text: string, tone: 'warning' | 'danger' } | null
}

export interface DetailSection {
  title: string
  /* Key figures (where and at what temperature a thing is kept): tinted tiles with larger values. */
  prominent?: boolean
  fields: DetailField[]
}
