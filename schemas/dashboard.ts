import { z } from 'zod'

/*
 * Widgets of the landing page. The order here is the default order on the page. Titles, default
 * visibility and who may see a widget are defined in server/crud/dashboard.server.ts.
 */
export const dashboardWidgetIdSchema = z.enum([
  'welcome',
  'project-bookmarks',
  'quicklinks',
  'urgent-tasks',
  'work-in-progress',
  'unclaimed-tasks',
  'new-projects',
  'user-requests'
])

export type DashboardWidgetId = z.infer<typeof dashboardWidgetIdSchema>

export const dashboardWidgetSettingSchema = z.strictObject({
  id: dashboardWidgetIdSchema,
  visible: z.boolean()
})

export type DashboardWidgetSetting = z.infer<typeof dashboardWidgetSettingSchema>

/* Icons a quicklink can carry. They are bound dynamically, so each is also in the uno.config.ts safelist. */
export const quicklinkIconSchema = z.enum([
  'i-lucide-link',
  'i-lucide-star',
  'i-lucide-search',
  'i-lucide-folder',
  'i-lucide-book-open',
  'i-lucide-file-text',
  'i-lucide-table',
  'i-lucide-calendar',
  'i-lucide-message-square',
  'i-lucide-flask-conical',
  'i-lucide-test-tubes',
  'i-lucide-dna',
  'i-lucide-microscope',
  'i-lucide-package',
  'i-lucide-refrigerator'
])

export type QuicklinkIcon = z.infer<typeof quicklinkIconSchema>

/* Never resolves, so a path that leaves this origin was pointing somewhere else. */
const LOCAL_BASE = 'http://local.invalid'

/*
 * A path within Firn or a web address. Anything else, such as `javascript:`, would run in Firn
 * when clicked. Paths are parsed the way a browser would, which reads "//host" and "/\\host" as
 * another site.
 */
export function isQuicklinkUrl(value: string): boolean {
  try {
    if (value.startsWith('/')) {
      const url = new URL(value, LOCAL_BASE)
      return url.origin === LOCAL_BASE && !url.pathname.startsWith('//')
    }
    return /^https?:\/\//i.test(value) && Boolean(new URL(value))
  }
  catch {
    return false
  }
}

export const QUICKLINKS_MAX = 20

export const quicklinkSchema = z.strictObject({
  id: z.string().min(1).max(64),
  label: z.string({ error: 'Enter a name' }).trim().min(1, 'Enter a name').max(40, 'Use at most 40 characters'),
  url: z.string({ error: 'Enter an address' }).trim().min(1, 'Enter an address').max(2000)
    .refine(isQuicklinkUrl, 'Enter a web address (https://…) or a Firn path (/…)'),
  icon: quicklinkIconSchema
})

export type Quicklink = z.infer<typeof quicklinkSchema>

export const updateLandingPageSchema = z.strictObject({
  /* Array order is the display order. */
  widgets: z.array(dashboardWidgetSettingSchema)
    .max(dashboardWidgetIdSchema.options.length)
    .refine(widgets => new Set(widgets.map(widget => widget.id)).size === widgets.length, 'Each widget may be listed only once'),
  /* Array order is the display order. */
  quicklinks: z.array(quicklinkSchema).max(QUICKLINKS_MAX, `You can have at most ${QUICKLINKS_MAX} quicklinks`)
})

export type UpdateLandingPageInput = z.infer<typeof updateLandingPageSchema>
