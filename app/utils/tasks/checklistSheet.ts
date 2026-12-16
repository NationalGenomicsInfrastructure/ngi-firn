import type { Content, TDocumentDefinitions, TableCell } from 'pdfmake/interfaces'
import { isOpenStepState } from '~~/schemas/tasks/enums'
import type { DisplayTask, DisplayTaskStep } from '~~/types/productivity'
import { slotLabel, stepNumbers, stepSummary } from '~/utils/tasks/steps'

/*
 * The paper checklist of a task.
 * *****************************
 *
 * Pure document definition, deliberately free of pdfmake and the DOM so it can be unit-tested; the
 * composable hands it to pdfmake. Only open steps are printed. The tick boxes are drawn as empty
 * bordered cells, because the default pdfmake font has no reliable ballot-box glyph.
 */

export interface ChecklistOptions {
  initialsAndDate: boolean
  notesLines: number
  /* Raw SVG markup of the logo for the page header; none is drawn when absent. */
  logoSvg?: string
  /* Barcode images (data URLs) by stepId, for steps that can be recorded by scanning. */
  codeImages?: Record<string, string>
  /* Injected for tests. */
  printedAt?: Date
}

export const DEFAULT_CHECKLIST_OPTIONS: ChecklistOptions = { initialsAndDate: true, notesLines: 4 }

const BOX_SIZE = 12
const ROW_PADDING = 4
const LOGO_WIDTH = 64
/* A code of 11 characters needs about 130 pt for a module of ~0.27 mm, which hand scanners read reliably. */
const CODE_WIDTH = 150
const CODE_HEIGHT = 30

/* The steps that belong on the sheet, in checklist order. */
export function openSteps(steps: DisplayTaskStep[]): DisplayTaskStep[] {
  return steps.filter(step => isOpenStepState(step.state))
}

interface ChecklistRow {
  stepId: string
  /* Number in the task's own checklist, as shown everywhere else. */
  number: number
  title: string
  details: string[]
  indent: boolean
}

/* One printable row per open step, numbered like the task page numbers them. */
export function checklistRows(steps: DisplayTaskStep[]): ChecklistRow[] {
  const numbers = stepNumbers(steps)
  return openSteps(steps).map((step) => {
    const details: string[] = []
    const payload = step.payload
    if (payload.kind === 'text') {
      if (payload.body) details.push(payload.body)
    }
    else {
      const from = payload.targetLocation
      if (from?.parent) details.push(`From: ${from.parent.name}${from.slot ? ` (${from.slot})` : ''}`)
      if (payload.destination) {
        const slot = payload.destination.position ? ` (${slotLabel(payload.destination.position)})` : ''
        details.push(`To: ${payload.destination.parent.entity.name}${slot}`)
      }
      if (payload.notes) details.push(payload.notes)
    }
    const after = step.dependsOn.flatMap(id => numbers.get(id) ?? [])
    if (after.length) details.push(`After ${after.map(n => `#${n}`).join(', ')}`)
    return {
      stepId: step.stepId,
      number: numbers.get(step.stepId)!,
      title: stepSummary(step),
      details,
      indent: step.followUpOf !== null
    }
  })
}

export function buildChecklistDoc(
  task: Pick<DisplayTask, 'title' | 'dueDate' | 'importance'>,
  steps: DisplayTaskStep[],
  options: ChecklistOptions = DEFAULT_CHECKLIST_OPTIONS
): TDocumentDefinitions {
  const rows = checklistRows(steps)
  if (rows.length === 0) throw new Error('This task has no open steps to print.')

  const printedAt = (options.printedAt ?? new Date()).toISOString().slice(0, 10)
  const meta = [
    task.dueDate ? `Due ${task.dueDate}` : null,
    task.importance === 'important' ? 'Important' : null,
    `Printed ${printedAt}`
  ].filter(Boolean).join(' · ')

  const head = (text: string): TableCell => ({ text, bold: true, fontSize: 8, color: '#555555' })
  const header: TableCell[] = [head(''), head('#'), head('Step')]
  const widths: (number | string)[] = [BOX_SIZE + 6, 22, '*']
  const withCodes = Object.keys(options.codeImages ?? {}).length > 0
  if (withCodes) {
    header.push(head('Scan to confirm step'))
    widths.push(CODE_WIDTH)
  }
  if (options.initialsAndDate) {
    header.push(head('Initials'), head('Date'))
    widths.push(48, 56)
  }

  const body: TableCell[][] = [header, ...rows.map((row) => {
    const cells: TableCell[] = [
      { canvas: [{ type: 'rect', x: 2, y: 1, w: BOX_SIZE, h: BOX_SIZE, lineWidth: 1, lineColor: '#000000' }] },
      { text: String(row.number), fontSize: 9, color: '#555555' },
      {
        stack: [
          { text: row.title, fontSize: 10, bold: true },
          ...row.details.map(detail => ({ text: detail, fontSize: 8, color: '#444444' }))
        ],
        margin: [row.indent ? 14 : 0, 0, 0, 0]
      }
    ]
    if (withCodes) {
      const image = options.codeImages?.[row.stepId]
      cells.push(image ? { image, fit: [CODE_WIDTH - 8, CODE_HEIGHT], alignment: 'center' } : { text: '' })
    }
    if (options.initialsAndDate) cells.push({ text: '' }, { text: '' })
    return cells
  })]

  const content: Content[] = [
    {
      columns: [
        {
          width: '*',
          stack: [
            { text: task.title, fontSize: 15, bold: true },
            { text: meta, fontSize: 8, color: '#555555', margin: [0, 2, 0, 0] }
          ]
        },
        ...(options.logoSvg ? [{ width: LOGO_WIDTH, svg: options.logoSvg, fit: [LOGO_WIDTH, LOGO_WIDTH / 2] as [number, number] }] : [])
      ],
      columnGap: 12,
      margin: [0, 0, 0, 8]
    },
    {
      table: { headerRows: 1, dontBreakRows: true, widths, body },
      layout: {
        hLineWidth: () => 0.5,
        // Rules around the hand-written columns only.
        vLineWidth: (index: number) => options.initialsAndDate && index >= widths.length - 2 ? 0.5 : 0,
        hLineColor: () => '#999999',
        vLineColor: () => '#999999',
        paddingTop: () => ROW_PADDING,
        paddingBottom: () => ROW_PADDING
      }
    }
  ]

  if (options.notesLines > 0) {
    content.push(
      { text: 'Notes', bold: true, fontSize: 9, margin: [0, 12, 0, 0] },
      {
        unbreakable: true,
        stack: Array.from({ length: options.notesLines }, () => ({
          canvas: [{ type: 'line', x1: 0, y1: 18, x2: 515, y2: 18, lineWidth: 0.5, lineColor: '#999999' }],
          height: 18
        }))
      }
    )
  }

  return {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 40],
    content,
    defaultStyle: { fontSize: 10 }
  }
}
