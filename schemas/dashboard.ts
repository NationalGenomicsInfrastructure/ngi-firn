import { z } from 'zod'

/*
 * Widgets of the landing page. The order here is the default order on the page. Titles, default
 * visibility and who may see a widget are defined in server/crud/dashboard.server.ts.
 */
export const dashboardWidgetIdSchema = z.enum([
  'welcome',
  'project-bookmarks',
  'work-in-progress',
  'unclaimed-tasks',
  'user-requests'
])

export type DashboardWidgetId = z.infer<typeof dashboardWidgetIdSchema>

export const dashboardWidgetSettingSchema = z.strictObject({
  id: dashboardWidgetIdSchema,
  visible: z.boolean()
})

export type DashboardWidgetSetting = z.infer<typeof dashboardWidgetSettingSchema>

export const updateLandingPageSchema = z.strictObject({
  /* Array order is the display order. */
  widgets: z.array(dashboardWidgetSettingSchema)
    .max(dashboardWidgetIdSchema.options.length)
    .refine(widgets => new Set(widgets.map(widget => widget.id)).size === widgets.length, 'Each widget may be listed only once')
})

export type UpdateLandingPageInput = z.infer<typeof updateLandingPageSchema>
