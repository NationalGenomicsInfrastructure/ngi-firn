import { TRPCClientError, type TRPCLink } from '@trpc/client'
import { observable } from '@trpc/server/observable'
import { createTRPCNuxtClient, httpBatchLink } from 'trpc-nuxt/client'
import type { FirnRouter } from '../../server/trpc/routers/index'
import { isBlockedWhilePlanning, planningRefusal, readPlanningSession } from '~/utils/tasks/planningSession'

/*
 * Safety net of the planning mode: while this tab plans a task, writes to the inventory are refused.
 * The inventory controls that were adapted plan a step instead; one that was not fails here rather
 * than moving a sample the user only meant to plan.
 */
const planningGuard: TRPCLink<FirnRouter> = () => ({ op, next }) => observable((observer) => {
  const session = isBlockedWhilePlanning(op.path, op.type) ? readPlanningSession() : null
  if (session) {
    observer.error(TRPCClientError.from(new Error(planningRefusal(session))))
    return
  }
  return next(op).subscribe(observer)
})

export default defineNuxtPlugin(() => {
  const trpc = createTRPCNuxtClient<FirnRouter>({
    links: [planningGuard, httpBatchLink({ url: '/api/trpc' })]
  })

  return {
    provide: {
      trpc
    }
  }
})
