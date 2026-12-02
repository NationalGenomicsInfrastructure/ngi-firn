/*
 * Task Steps Router - Table of Contents
 * *************************************
 *
 * All procedures use taskProcedure. Structural edits are owner-only and limited to planned steps;
 * the services enforce both.
 *
 * QUERIES:
 * list - Every step of a task in checklist order
 * planningMoveTargets - Destinations for a planned move, including containers the task will store
 *
 * MUTATIONS:
 * add - Append steps (inventory addressed by kind + slug)
 * addNewObject - Register a new container or item as expected and add the step placing it
 * update - Edit a planned step's payload and/or dependencies
 * setDependencies - Replace a planned step's prerequisites
 * remove - Delete a planned step nothing depends on
 * reorder - Set the checklist order of every step
 */

import { createTRPCRouter } from '../../init'
import { taskProcedure } from './procedure'
import { withTaskSlug } from '~~/schemas/tasks/common'
import { taskBySlugSchema } from '~~/schemas/tasks/tasks'
import {
  addNewObjectSchema,
  addStepsSchema,
  planningMoveTargetsSchema,
  removePlannedStepSchema,
  reorderStepsSchema,
  setStepDependenciesSchema,
  updatePlannedStepSchema
} from '~~/schemas/tasks/steps'
import type { DisplayTaskStep, TaskStepDocument } from '~~/types/productivity'
import type { FirnUser } from '~~/types/auth'
import type { ContainerMoveTarget, ItemMoveTarget } from '~~/types/inventory'

async function plannedObjects() {
  return await import('../../../crud/tasks/plannedObjects.server')
}

async function stepService() {
  return (await import('../../../crud/tasks/steps.server')).TaskStepService
}

/* Project stored steps (as returned by a mutation) to their client-safe form for the actor. */
async function toDisplaySteps(actor: FirnUser, taskSlug: string, steps: TaskStepDocument[]): Promise<DisplayTaskStep[]> {
  return (await stepService()).toDisplayStepsFor(actor, taskSlug, steps)
}

export const taskStepsRouter = createTRPCRouter({

  list: taskProcedure
    .input(taskBySlugSchema)
    .query(async ({ input, ctx }): Promise<DisplayTaskStep[]> => {
      return (await stepService()).listSteps(ctx.firnUser, input.taskSlug)
    }),

  planningMoveTargets: taskProcedure
    .input(withTaskSlug(planningMoveTargetsSchema))
    .query(async ({ input, ctx }): Promise<(ItemMoveTarget | ContainerMoveTarget)[]> => {
      return (await plannedObjects()).planningMoveTargets(ctx.firnUser, input.taskSlug, input)
    }),

  addNewObject: taskProcedure
    .input(withTaskSlug(addNewObjectSchema))
    .mutation(async ({ input, ctx }): Promise<DisplayTaskStep> => {
      const step = await (await plannedObjects()).addNewObject(ctx.firnUser, input.taskSlug, input)
      const [display] = await toDisplaySteps(ctx.firnUser, input.taskSlug, [step])
      return display!
    }),

  add: taskProcedure
    .input(withTaskSlug(addStepsSchema))
    .mutation(async ({ input, ctx }): Promise<DisplayTaskStep[]> => {
      const steps = await (await stepService()).addSteps(ctx.firnUser, input.taskSlug, input.steps)
      return toDisplaySteps(ctx.firnUser, input.taskSlug, steps)
    }),

  update: taskProcedure
    .input(withTaskSlug(updatePlannedStepSchema))
    .mutation(async ({ input: { taskSlug, stepId, ...patch }, ctx }): Promise<DisplayTaskStep> => {
      const step = await (await stepService()).updatePlannedStep(ctx.firnUser, taskSlug, stepId, patch)
      const [display] = await toDisplaySteps(ctx.firnUser, taskSlug, [step])
      return display!
    }),

  setDependencies: taskProcedure
    .input(withTaskSlug(setStepDependenciesSchema))
    .mutation(async ({ input, ctx }): Promise<DisplayTaskStep> => {
      const step = await (await stepService()).setDependencies(ctx.firnUser, input.taskSlug, input.stepId, input.dependsOn)
      const [display] = await toDisplaySteps(ctx.firnUser, input.taskSlug, [step])
      return display!
    }),

  remove: taskProcedure
    .input(withTaskSlug(removePlannedStepSchema))
    .mutation(async ({ input, ctx }): Promise<{ stepId: string }> => {
      await (await stepService()).removePlannedStep(ctx.firnUser, input.taskSlug, input.stepId)
      return { stepId: input.stepId }
    }),

  reorder: taskProcedure
    .input(withTaskSlug(reorderStepsSchema))
    .mutation(async ({ input, ctx }): Promise<DisplayTaskStep[]> => {
      const steps = await (await stepService()).reorderSteps(ctx.firnUser, input.taskSlug, input.orderedStepIds)
      return toDisplaySteps(ctx.firnUser, input.taskSlug, steps)
    })
})
