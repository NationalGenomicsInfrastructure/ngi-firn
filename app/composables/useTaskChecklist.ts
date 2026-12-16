import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import logoSvg from '~/assets/images/logos/FirnLogo.svg?raw'
import { loadBarcodeDependencies } from '~/utils/barcodeRendering'
import { buildChecklistDoc } from '~/utils/tasks/checklistSheet'
import type { ChecklistOptions } from '~/utils/tasks/checklistSheet'
import type { DisplayTask, DisplayTaskStep } from '~~/types/productivity'

/* Renders the paper checklist of a task; pdfmake is loaded on first use. */
export function useTaskChecklist() {
  type Task = Pick<DisplayTask, 'title' | 'dueDate' | 'importance' | 'slug'>

  async function previewChecklist(task: Task, steps: DisplayTaskStep[], options: ChecklistOptions) {
    const { pdfMake } = await loadBarcodeDependencies()
    pdfMake.createPdf(buildChecklistDoc(task, steps, { ...options, logoSvg }) as TDocumentDefinitions).open()
  }

  async function downloadChecklist(task: Task, steps: DisplayTaskStep[], options: ChecklistOptions) {
    const { pdfMake } = await loadBarcodeDependencies()
    pdfMake.createPdf(buildChecklistDoc(task, steps, { ...options, logoSvg }) as TDocumentDefinitions)
      .download(`checklist-${task.slug}.pdf`)
  }

  return { previewChecklist, downloadChecklist }
}
