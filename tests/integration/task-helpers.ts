/* Helpers shared by the task integration suites. */
import { TaskActivationService } from '../../server/crud/tasks/activation.server'
import { TaskExecutionService } from '../../server/crud/tasks/execution.server'
import type { FirnUser } from '../../types/auth'
import type { RecordOutcomesSchemaInput } from '../../schemas/tasks/execution'

/*
 * Record every step of an activation as done, leaving follow-ups open. The request depends only on
 * the activation, so calling it again with the same operationId is a genuine retry.
 */
export async function recordAllDone(
  actor: FirnUser,
  taskSlug: string,
  input: Omit<RecordOutcomesSchemaInput, 'outcomes'>
) {
  const activation = await TaskActivationService.getActivation(actor, taskSlug, input.activationId)
  const outcomes = activation.steps
    .filter(step => !step.followUpOf)
    .map(step => ({ stepId: step.stepId, result: 'completed' as const }))
  return TaskExecutionService.recordOutcomes(actor, taskSlug, { ...input, outcomes })
}
