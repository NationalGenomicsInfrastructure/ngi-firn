import { useQuery } from '@pinia/colada'
import { createSharedComposable, useMounted, useSessionStorage } from '@vueuse/core'
import type { AddNewObjectSchemaInput, StepDefinitionSchemaInput } from '~~/schemas/tasks/steps'
import { addNewObjectStep, addTaskSteps } from '~/utils/mutations/tasks/steps'
import { taskStepsQuery } from '~/utils/queries/tasks/steps'
import { taskQuery } from '~/utils/queries/tasks/tasks'
import { hasTrpcErrorCode } from '~/utils/errors'
import { plannedCells } from '~/utils/tasks/planning'
import {
  type PlanningSession,
  PLANNING_SESSION_KEY,
  planningSessionSerializer
} from '~/utils/tasks/planningSession'

/*
 * Planning mode: filling a task's checklist from the normal inventory pages. The draft task is the
 * basket; planned steps are stored at once and reserve nothing. The session only remembers which
 * task this tab plans, and the tRPC client plugin refuses inventory writes while one is active.
 */

/*
 * One ref for all components in the browser; on the server every call gets its own, so nothing is
 * shared between requests. It writes synchronously because the tRPC link reads the storage directly.
 */
export const useStoredPlanningSession = createSharedComposable(() =>
  useSessionStorage<PlanningSession | null>(PLANNING_SESSION_KEY, null, {
    serializer: planningSessionSerializer,
    flush: 'sync'
  }))

/*
 * Whether this tab plans a task, for rendering. The server knows no session, so it only turns true
 * once the component is mounted, which keeps hydration consistent.
 */
export function useIsPlanning() {
  const session = useStoredPlanningSession()
  const isMounted = useMounted()
  return computed(() => isMounted.value && session.value !== null)
}

/* The cells of a container the task planned in this tab already targets; empty when not planning. */
export function usePlannedCells(containerSlug: () => string) {
  const { steps } = usePlanningSession()
  return computed(() => plannedCells(steps.value ?? [], containerSlug()))
}

export function usePlanningSession() {
  const session = useStoredPlanningSession()

  const taskSlug = computed(() => session.value?.taskSlug ?? '')
  const isPlanning = useIsPlanning()

  // Own observers, yet in line with useTaskSteps: their keys only name a task while planning, and
  // then they are enabled (see "one `enabled` per query key" in docs/trpc.md).
  const { state: taskState } = useQuery(() => ({
    ...taskQuery(taskSlug.value),
    enabled: import.meta.client && isPlanning.value
  }))
  const { state: stepsState } = useQuery(() => ({
    ...taskStepsQuery(taskSlug.value),
    enabled: import.meta.client && isPlanning.value
  }))

  const task = computed(() => isPlanning.value ? taskState.value.data : undefined)
  const steps = computed(() => isPlanning.value ? stepsState.value.data : undefined)
  /* The task is gone, or the user may no longer plan it (published elsewhere, archived, handed over). */
  const isUnavailable = computed(() =>
    isPlanning.value
    && (hasTrpcErrorCode(taskState.value.error, 'NOT_FOUND')
      || (task.value !== undefined && !task.value.actions.planSteps)))

  function start(next: PlanningSession) {
    session.value = next
  }

  function finish() {
    session.value = null
  }

  const { mutateAsync: addStepsAsync, isLoading: isAddingSteps } = addTaskSteps()

  /* Add steps to the task being planned. Rejects when that failed; the reason has been shown. */
  async function plan(definitions: StepDefinitionSchemaInput[]) {
    if (!session.value) return
    await addStepsAsync({ taskSlug: session.value.taskSlug, steps: definitions })
  }

  const { mutateAsync: addObjectAsync, isLoading: isAddingObject } = addNewObjectStep()
  /* The request that has not succeeded yet. Sending it again reuses its id, so it adds nothing twice. */
  let pending: { request: string, operationId: string } | undefined

  /* Register a new object and plan its placement. Rejects when that failed, like plan(). */
  async function planNewObject(input: Pick<AddNewObjectSchemaInput, 'object' | 'destination'>) {
    if (!session.value) return
    const request = JSON.stringify([session.value.taskSlug, input])
    if (pending?.request !== request) pending = { request, operationId: crypto.randomUUID() }
    const step = await addObjectAsync({ ...input, taskSlug: session.value.taskSlug, operationId: pending.operationId })
    pending = undefined
    return step
  }

  return {
    session: readonly(session),
    isPlanning,
    taskSlug,
    task,
    steps,
    isUnavailable,
    start,
    finish,
    plan,
    isAddingSteps,
    planNewObject,
    isAddingObject
  }
}
