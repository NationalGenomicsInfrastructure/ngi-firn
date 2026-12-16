import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import logoSvg from '~/assets/images/logos/FirnLogo.svg?raw'
import { loadBarcodeDependencies, renderBarcodeDataUrl } from '~/utils/barcodeRendering'
import { buildChecklistDoc } from '~/utils/tasks/checklistSheet'
import type { ChecklistOptions } from '~/utils/tasks/checklistSheet'
import type { DisplayTask, DisplayTaskStep } from '~~/types/productivity'

/* Renders the paper checklist of a task; pdfmake is loaded on first use. */
export function useTaskChecklist() {
  type Task = Pick<DisplayTask, 'title' | 'dueDate' | 'importance' | 'slug'>

  /* `codes` are step codes by stepId (schemas/tasks/stepCode.ts), printed as scannable barcodes. */
  async function buildDoc(task: Task, steps: DisplayTaskStep[], options: ChecklistOptions, codes: Record<string, string>) {
    const entries = await Promise.all(Object.entries(codes).map(async ([stepId, code]) =>
      [stepId, await renderBarcodeDataUrl(code, { width: 3, height: 80, margin: 12, displayValue: false })] as const))
    return buildChecklistDoc(task, steps, { ...options, logoSvg, codeImages: Object.fromEntries(entries) }) as TDocumentDefinitions
  }

  async function previewChecklist(task: Task, steps: DisplayTaskStep[], options: ChecklistOptions, codes: Record<string, string> = {}) {
    const { pdfMake } = await loadBarcodeDependencies()
    pdfMake.createPdf(await buildDoc(task, steps, options, codes)).open()
  }

  async function downloadChecklist(task: Task, steps: DisplayTaskStep[], options: ChecklistOptions, codes: Record<string, string> = {}) {
    const { pdfMake } = await loadBarcodeDependencies()
    pdfMake.createPdf(await buildDoc(task, steps, options, codes)).download(`checklist-${task.slug}.pdf`)
  }

  return { previewChecklist, downloadChecklist }
}
