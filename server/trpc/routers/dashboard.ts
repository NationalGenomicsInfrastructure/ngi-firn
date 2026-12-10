import { TRPCError } from '@trpc/server'
import { authedProcedure, createTRPCRouter, getFirnUser } from '../init'
import { updateLandingPageSchema } from '../../../schemas/dashboard'
import type { DisplayLandingPage } from '../../../types/dashboard'

// Not firnUserProcedure: that one does not check whether the account is approved or retired.
const selfProcedure = authedProcedure.use(getFirnUser).use(({ ctx, next }) => {
  if (!ctx.firnUser) {
    throw new TRPCError({ code: 'UNAUTHORIZED' })
  }
  return next({ ctx: { ...ctx, firnUser: ctx.firnUser, isAdmin: ctx.secure?.isAdmin === true } })
})

export const dashboardRouter = createTRPCRouter({
  getLandingPage: selfProcedure
    .query(async ({ ctx }): Promise<DisplayLandingPage> => {
      const { DashboardService } = await import('../../crud/dashboard.server')
      return await DashboardService.getLandingPage(ctx.firnUser._id, ctx.isAdmin)
    }),

  updateLandingPage: selfProcedure
    .input(updateLandingPageSchema)
    .mutation(async ({ ctx, input }): Promise<DisplayLandingPage> => {
      const { DashboardService, DashboardPermissionError } = await import('../../crud/dashboard.server')
      try {
        return await DashboardService.saveLandingPage(ctx.firnUser._id, input, ctx.isAdmin)
      }
      catch (error) {
        if (error instanceof DashboardPermissionError) {
          throw new TRPCError({ code: 'FORBIDDEN', message: error.message })
        }
        throw error
      }
    })
})
