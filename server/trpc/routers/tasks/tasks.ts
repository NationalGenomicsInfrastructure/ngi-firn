/*
 * Tasks Router - Table of Contents
 * ********************************
 *
 * All procedures use taskProcedure (authenticated Firn user, task errors mapped to tRPC codes).
 * Authorization is enforced inside the services; the router only validates and projects.
 *
 * QUERIES:
 * list - Tasks the user can see (owned, responsible, viewer or public)
 * listMyUrgent - Open, urgent tasks the user owns or is responsible for
 * listPool - Public, open, unassigned tasks available for claiming
 * listByProject - Tasks linked to a project (LIMS project id)
 * listByInventory - Tasks linked to an inventory object (kind + slug)
 * listItemsWithOpenSteps - Slugs of items that have an open step with given actions (any task)
 * getBySlug - One task
 * getProjects - Full details of a task's linked projects (fetched from the projects DB)
 *
 * MUTATIONS:
 * create, updateMetadata, linkProject, unlinkProject, setSharing, finalize, transferOwnership, cancel, delete
 * claim, releaseResponsibility
 */

import { createTRPCRouter } from '../../init'
import { taskProcedure } from './procedure'
import { withTaskSlug } from '~~/schemas/tasks/common'
import {
  createTaskSchema,
  itemsWithOpenStepsSchema,
  listTasksByInventorySchema,
  listTasksByProjectSchema,
  listMyUrgentTasksSchema,
  listTasksSchema,
  setSharingSchema,
  taskBySlugSchema,
  taskProjectLinkSchema,
  transferOwnershipSchema,
  updateTaskMetadataSchema
} from '~~/schemas/tasks/tasks'
import type { TaskListResult as TaskListPage } from '../../../crud/tasks/tasks.server'
import type { FirnUser } from '~~/types/auth'
import type { InventoryProjectRef } from '~~/types/inventory'
import type { DisplayTask, TaskDocument } from '~~/types/productivity'

async function taskService() {
  return (await import('../../../crud/tasks/tasks.server')).TaskService
}

/* Project a stored task (as returned by a mutation) to its client-safe form for the actor. */
async function toDisplay(task: TaskDocument, actor: FirnUser): Promise<DisplayTask> {
  const TaskService = await taskService()
  return TaskService.toDisplayTask(task, actor, await TaskService.getStepsForTask(task._id))
}

export const tasksRouter = createTRPCRouter({

  // Queries

  list: taskProcedure
    .input(listTasksSchema)
    .query(async ({ input, ctx }): Promise<TaskListPage> => {
      return (await taskService()).listForUser(ctx.firnUser, input)
    }),

  listMyUrgent: taskProcedure
    .input(listMyUrgentTasksSchema)
    .query(async ({ input, ctx }): Promise<TaskListPage> => {
      return (await taskService()).listMyUrgent(ctx.firnUser, input)
    }),

  listPool: taskProcedure
    .input(listTasksSchema)
    .query(async ({ input, ctx }): Promise<TaskListPage> => {
      return (await taskService()).listPool(ctx.firnUser, input)
    }),

  listByProject: taskProcedure
    .input(listTasksByProjectSchema)
    .query(async ({ input: { projectId, ...options }, ctx }): Promise<TaskListPage> => {
      return (await taskService()).listByProject(ctx.firnUser, projectId, options)
    }),

  listByInventory: taskProcedure
    .input(listTasksByInventorySchema)
    .query(async ({ input: { kind, slug, ...options }, ctx }): Promise<TaskListPage> => {
      return (await taskService()).listByInventory(ctx.firnUser, kind, slug, options)
    }),

  listItemsWithOpenSteps: taskProcedure
    .input(itemsWithOpenStepsSchema)
    .query(async ({ input }): Promise<string[]> => {
      return (await taskService()).listItemsWithOpenSteps(input.actions)
    }),

  getBySlug: taskProcedure
    .input(taskBySlugSchema)
    .query(async ({ input, ctx }): Promise<DisplayTask> => {
      return (await taskService()).getDisplayTask(ctx.firnUser, input.taskSlug)
    }),

  getProjects: taskProcedure
    .input(taskBySlugSchema)
    .query(async ({ input, ctx }): Promise<InventoryProjectRef[]> => {
      return (await taskService()).getProjectDetails(ctx.firnUser, input.taskSlug)
    }),

  // Mutations

  create: taskProcedure
    .input(createTaskSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayTask> => {
      return toDisplay(await (await taskService()).createTask(ctx.firnUser, input), ctx.firnUser)
    }),

  updateMetadata: taskProcedure
    .input(withTaskSlug(updateTaskMetadataSchema))
    .mutation(async ({ input: { taskSlug, ...patch }, ctx }): Promise<DisplayTask> => {
      return toDisplay(await (await taskService()).updateMetadata(ctx.firnUser, taskSlug, patch), ctx.firnUser)
    }),

  linkProject: taskProcedure
    .input(withTaskSlug(taskProjectLinkSchema))
    .mutation(async ({ input, ctx }): Promise<DisplayTask> => {
      const task = await (await taskService()).linkProject(ctx.firnUser, input.taskSlug, input.projectId)
      return toDisplay(task, ctx.firnUser)
    }),

  unlinkProject: taskProcedure
    .input(withTaskSlug(taskProjectLinkSchema))
    .mutation(async ({ input, ctx }): Promise<DisplayTask> => {
      const task = await (await taskService()).unlinkProject(ctx.firnUser, input.taskSlug, input.projectId)
      return toDisplay(task, ctx.firnUser)
    }),

  setSharing: taskProcedure
    .input(withTaskSlug(setSharingSchema))
    .mutation(async ({ input: { taskSlug, ...sharing }, ctx }): Promise<DisplayTask> => {
      return toDisplay(await (await taskService()).setSharing(ctx.firnUser, taskSlug, sharing), ctx.firnUser)
    }),

  finalize: taskProcedure
    .input(taskBySlugSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayTask> => {
      return toDisplay(await (await taskService()).finalizeTask(ctx.firnUser, input.taskSlug), ctx.firnUser)
    }),

  transferOwnership: taskProcedure
    .input(withTaskSlug(transferOwnershipSchema))
    .mutation(async ({ input, ctx }): Promise<DisplayTask> => {
      const task = await (await taskService()).transferOwnership(ctx.firnUser, input.taskSlug, input.newOwnerFirnId)
      return toDisplay(task, ctx.firnUser)
    }),

  cancel: taskProcedure
    .input(taskBySlugSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayTask> => {
      return toDisplay(await (await taskService()).cancelTask(ctx.firnUser, input.taskSlug), ctx.firnUser)
    }),

  delete: taskProcedure
    .input(taskBySlugSchema)
    .mutation(async ({ input, ctx }): Promise<{ slug: string }> => {
      await (await import('../../../crud/tasks/deletion.server')).deleteTask(ctx.firnUser, input.taskSlug)
      return { slug: input.taskSlug }
    }),

  claim: taskProcedure
    .input(taskBySlugSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayTask> => {
      return toDisplay(await (await taskService()).claimTask(ctx.firnUser, input.taskSlug), ctx.firnUser)
    }),

  releaseResponsibility: taskProcedure
    .input(taskBySlugSchema)
    .mutation(async ({ input, ctx }): Promise<DisplayTask> => {
      return toDisplay(await (await taskService()).releaseResponsibility(ctx.firnUser, input.taskSlug), ctx.firnUser)
    })
})
