import type { BaseDocument } from '../server/database/couchdb'
import type { DashboardWidgetSetting, Quicklink } from '../schemas/dashboard'

/*
 * Per-user settings, one document per user with the id `userconfig-<user _id>`.
 *
 * Deliberately not part of FirnUser: the user document is rewritten on every login and token
 * check without retrying on conflicts, so saving settings there could collide with those writes.
 * A user without a document gets the defaults.
 */
export interface FirnUserConfigDocument extends BaseDocument {
  type: 'firnUserConfig'
  schema: 1
  landingPage: {
    /* Array order is the display order. Widgets added to Firn later may be missing. */
    widgets: DashboardWidgetSetting[]
    quicklinks: Quicklink[]
  }
  updatedAt: string
}

/* A widget as offered to the current user. */
export interface DisplayDashboardWidget extends DashboardWidgetSetting {
  title: string
  description: string
}

export interface DisplayLandingPage {
  widgets: DisplayDashboardWidget[]
  quicklinks: Quicklink[]
}
