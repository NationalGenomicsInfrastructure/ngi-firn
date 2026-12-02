import type { Serializer } from '@vueuse/core'

/*
 * The planning session: which task this browser tab is currently planning in the inventory.
 *
 * It lives in sessionStorage, so it belongs to one tab, survives a reload and ends with the tab.
 * Components use composables/usePlanningSession.ts; the tRPC client plugin, which runs outside
 * them, reads the stored value with readPlanningSession().
 */

export interface PlanningSession {
  taskSlug: string
  /* Only to name the task in the banner and in messages without waiting for a query. */
  title: string
}

export const PLANNING_SESSION_KEY = 'firn:planning-session'

/* Anything that is not a complete session reads as "not planning". */
export const planningSessionSerializer: Serializer<PlanningSession | null> = {
  read(raw) {
    try {
      const stored = JSON.parse(raw) as Partial<PlanningSession> | null
      return typeof stored?.taskSlug === 'string' && typeof stored.title === 'string'
        ? { taskSlug: stored.taskSlug, title: stored.title }
        : null
    }
    catch {
      return null
    }
  },
  write: session => JSON.stringify(session)
}

/* The one inventory write that stays live while planning: /scan applies what was scanned at once. */
const LIVE_PROCEDURE = 'inventory.barcodes.applyBarcodeScan'

export function readPlanningSession(): PlanningSession | null {
  if (!import.meta.client) return null
  try {
    return planningSessionSerializer.read(sessionStorage.getItem(PLANNING_SESSION_KEY) ?? 'null')
  }
  catch {
    // Storage can be blocked; that must not make the tRPC link fail every inventory write.
    return null
  }
}

/*
 * Whether a tRPC call must be refused while planning. Writing to the inventory is what planning
 * replaces, so a control that was not adapted fails instead of moving a sample.
 */
export function isBlockedWhilePlanning(procedure: string, type: string): boolean {
  return type === 'mutation' && procedure.startsWith('inventory.') && procedure !== LIVE_PROCEDURE
}

export function planningRefusal(session: PlanningSession): string {
  return `You are planning “${session.title}” in this tab, so nothing in the inventory can be changed. Finish planning first, or plan this change as a step.`
}
