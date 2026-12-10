import type { DisplayMyTaskActivation } from '~~/types/productivity'

/* The user's unfinished work on one task. */
export interface Plan {
  taskSlug: string
  task: DisplayMyTaskActivation['task']
  activations: DisplayMyTaskActivation[]
}

/* One entry per task, in the server's order (earliest due date first). */
export function groupActivationsByTask(activations: DisplayMyTaskActivation[]): Plan[] {
  const bySlug = new Map<string, Plan>()
  for (const activation of activations) {
    const { taskSlug, task } = activation
    const plan = bySlug.get(taskSlug) ?? { taskSlug, task, activations: [] }
    plan.activations.push(activation)
    bySlug.set(taskSlug, plan)
  }
  return [...bySlug.values()]
}

export function heldStepCount(plan: Plan): number {
  return plan.activations.reduce((sum, activation) => sum + activation.steps.filter(step => step.state === 'held').length, 0)
}

export function planNeedsReconciliation(plan: Plan): boolean {
  return plan.activations.some(activation => activation.state === 'needs_reconciliation')
}
