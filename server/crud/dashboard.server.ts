/*
 * DashboardService - per-user landing page settings.
 *
 * getLandingPage(userId, isAdmin) - The widgets offered to the user, in their order, and their quicklinks
 * saveLandingPage(userId, input, isAdmin) - Store the user's order, visibility and quicklinks
 * deleteUserConfig(userId) - Remove the settings of a deleted user
 */
import { couchDB, isCouchConflict } from '../database/couchdb'
import { dashboardWidgetIdSchema } from '../../schemas/dashboard'
import type { DashboardWidgetId, DashboardWidgetSetting, UpdateLandingPageInput } from '../../schemas/dashboard'
import type { DisplayLandingPage, FirnUserConfigDocument } from '../../types/dashboard'

interface WidgetDefinition {
  title: string
  description: string
  defaultVisible: boolean
  adminOnly?: boolean
}

const WIDGETS: Record<DashboardWidgetId, WidgetDefinition> = {
  'welcome': {
    title: 'Welcome card',
    description: 'Your name, role and Firn ID.',
    defaultVisible: true
  },
  'project-bookmarks': {
    title: 'Project bookmarks',
    description: 'The projects you have bookmarked.',
    defaultVisible: true
  },
  'quicklinks': {
    title: 'Quicklinks',
    description: 'Large buttons to the pages you choose, inside or outside Firn.',
    defaultVisible: false
  },
  'urgent-tasks': {
    title: 'My urgent tasks',
    description: 'Tasks you own or are responsible for that are due soon or have waited too long.',
    defaultVisible: true
  },
  'work-in-progress': {
    title: 'My work in progress',
    description: 'Tasks with activated steps that you still have to record.',
    defaultVisible: false
  },
  'unclaimed-tasks': {
    title: 'Unclaimed tasks',
    description: 'Public tasks that nobody has taken on yet.',
    defaultVisible: false
  },
  'new-projects': {
    title: 'New projects',
    description: 'The open projects that were started most recently.',
    defaultVisible: false
  },
  'admin-tasks': {
    title: 'Administrative tasks',
    description: 'What is waiting for an administrator, such as new accounts to approve.',
    defaultVisible: true,
    adminOnly: true
  }
}

export class DashboardPermissionError extends Error {
  override name = 'DashboardPermissionError'
}

function configDocId(userId: string): string {
  return `userconfig-${userId}`
}

function isAvailable(id: DashboardWidgetId, isAdmin: boolean): boolean {
  return isAdmin || !WIDGETS[id].adminOnly
}

/*
 * The stored settings, restricted to the widgets the user may see. Stored entries of widgets that
 * no longer exist are dropped; widgets without a stored entry follow with their default visibility.
 */
function resolveWidgets(stored: DashboardWidgetSetting[], isAdmin: boolean): DashboardWidgetSetting[] {
  const remaining = new Set(dashboardWidgetIdSchema.options.filter(id => isAvailable(id, isAdmin)))
  const kept = stored.filter(widget => remaining.delete(widget.id))
  const added = [...remaining].map(id => ({ id, visible: WIDGETS[id].defaultVisible }))
  return [...kept, ...added]
}

function toDisplayLandingPage(stored: FirnUserConfigDocument['landingPage'] | undefined, isAdmin: boolean): DisplayLandingPage {
  return {
    quicklinks: stored?.quicklinks ?? [],
    widgets: resolveWidgets(stored?.widgets ?? [], isAdmin).map(({ id, visible }) => ({
      id,
      visible,
      title: WIDGETS[id].title,
      description: WIDGETS[id].description
    }))
  }
}

export const DashboardService = {
  async getLandingPage(userId: string, isAdmin: boolean): Promise<DisplayLandingPage> {
    const config = await couchDB.getDocument<FirnUserConfigDocument>(configDocId(userId))
    return toDisplayLandingPage(config?.landingPage, isAdmin)
  },

  /* Replaces the stored settings. A concurrent save is retried from a fresh read; the last one wins. */
  async saveLandingPage(userId: string, input: UpdateLandingPageInput, isAdmin: boolean): Promise<DisplayLandingPage> {
    if (input.widgets.some(widget => !isAvailable(widget.id, isAdmin))) {
      throw new DashboardPermissionError('This widget is only available to administrators')
    }

    const _id = configDocId(userId)
    for (let attempt = 1; ; attempt++) {
      const existing = await couchDB.getDocument<FirnUserConfigDocument>(_id)
      const config = {
        type: 'firnUserConfig' as const,
        schema: 1 as const,
        landingPage: input,
        updatedAt: new Date().toISOString()
      }
      try {
        if (existing) {
          await couchDB.updateDocument(_id, { ...existing, ...config }, existing._rev)
        }
        else {
          await couchDB.createDocument({ _id, ...config })
        }
        return toDisplayLandingPage(input, isAdmin)
      }
      catch (error) {
        if (!isCouchConflict(error) || attempt >= 3) throw error
      }
    }
  },

  async deleteUserConfig(userId: string): Promise<void> {
    const config = await couchDB.getDocument<FirnUserConfigDocument>(configDocId(userId))
    if (config) {
      await couchDB.deleteDocument(config._id, config._rev)
    }
  }
}
