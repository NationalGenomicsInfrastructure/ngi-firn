/*
 * Deleting a task together with everything it owns.
 *
 * There is no archive: a task is transient help for getting work done, and the inventory keeps its
 * own action log of who did what to which object. A draft or a closed (completed or cancelled) task
 * can be deleted by its owner; open work has to be cancelled first, and live activations block the
 * delete because they still hold inventory.
 *
 * Deleted with the task: its activations, operation records and steps, and the objects its
 * "add new object" steps registered that were never received (still awaiting placement). The task
 * document goes last, so an interrupted delete leaves a task that can still be found and deleted
 * again, which resumes the cleanup.
 *
 * Kept apart from TaskService, which performs no inventory mutation.
 */
import { couchDB } from '../../database/couchdb'
import type { FirnUser } from '../../../types/auth'
import type { Container, InventoryItem } from '../../../types/inventory'
import type { TaskDocument, TaskOperationDocument, TaskStepDocument } from '../../../types/productivity'
import { assertCanManageTask, assertTaskCanBeDeleted, liveWorkRefusal } from '../../auth/taskPolicy'
import { ContainerService } from '../inventory/containers.server'
import { ItemService } from '../inventory/items.server'
import { TaskConflictError, TaskValidationError } from './common'
import { isOpenStepState, loadActivationsForTask, loadStepsForTask } from './stepState.server'
import { TaskService } from './tasks.server'

export async function deleteTask(actor: FirnUser, slug: string): Promise<void> {
  const task = await TaskService.requireReadableTask(actor, slug)
  assertCanManageTask(task, actor)
  assertTaskCanBeDeleted(task)
  const activations = await loadActivationsForTask(task._id)
  const refusal = liveWorkRefusal(activations, 'deleted')
  if (refusal) throw new TaskValidationError(refusal)

  const steps = await loadStepsForTask(task._id)
  await removeUnreceivedObjects(actor, steps)

  // Re-read the steps: removing an object cancels the steps that referred to it (new revisions).
  await deleteAll(activations)
  await deleteAll(await loadOperationsForTask(task._id))
  await deleteAll(await loadStepsForTask(task._id))
  await deleteAll([task])
}

/*
 * Delete the objects this task's "add new object" steps registered and nobody has received yet.
 * Such an object exists only because of the task. Once received (placed by the task or by hand) it
 * is ordinary inventory and stays, and so does one that another task's open steps still plan with.
 * Failures are logged, never fatal: the task delete goes ahead.
 */
async function removeUnreceivedObjects(actor: FirnUser, steps: TaskStepDocument[]): Promise<void> {
  for (const step of steps) {
    if (step.payload.kind !== 'inventory' || step.payload.action !== 'place' || step.state === 'completed') continue
    const id = step.payload.target.ref.id
    // Only objects registered by a task step carry this id (see registerAndPlan in plannedObjects.server.ts).
    if (!id.startsWith('item-op-') && !id.startsWith('container-op-')) continue
    const doc = await couchDB.getDocument<Container | InventoryItem>(id)
    if (!doc || doc.status !== 'awaiting_placement') continue
    // Another task still plans with it (e.g. places it, or fills it): it is not this task's alone.
    if (await plannedByOtherTask(id, step.task.id)) continue
    try {
      const { failures } = doc.type === 'inventoryItem'
        ? await ItemService.deleteItem({ itemSlug: [doc.slug] }, actor)
        : await ContainerService.deleteContainer({ containerSlug: [doc.slug] }, actor)
      for (const failure of failures) {
        console.error(`Failed to remove unreceived "${failure.slug}" with its task:`, failure.error)
      }
    }
    catch (error) {
      console.error(`Failed to remove unreceived "${doc.slug}" with its task:`, error)
    }
  }
}

/* Whether an open step of a task other than `taskId` has the object as target or destination. */
async function plannedByOtherTask(objectId: string, taskId: string): Promise<boolean> {
  for (const view of ['steps_by_target', 'steps_by_destination'] as const) {
    const rows = (await couchDB.queryView<string, null, TaskStepDocument>('firn-tasks', view, {
      key: objectId,
      include_docs: true
    })).rows
    if (rows.some(row => row.doc && row.doc.task.id !== taskId && isOpenStepState(row.doc.state))) return true
  }
  return false
}

async function loadOperationsForTask(taskId: string): Promise<TaskOperationDocument[]> {
  const rows = (await couchDB.queryView<string, null, TaskOperationDocument>('firn-tasks', 'operations_by_task', {
    key: taskId,
    include_docs: true
  })).rows
  return rows.map(r => r.doc).filter((d): d is TaskOperationDocument => !!d && d.type === 'taskOperation')
}

/*
 * Delete documents in one bulk request. A document changed meanwhile (conflict) fails the call; the
 * caller retries the whole delete, which picks up where this one stopped.
 */
async function deleteAll(docs: Pick<TaskDocument, '_id' | '_rev'>[]): Promise<void> {
  if (docs.length === 0) return
  const results = await couchDB.bulkUpdateDocuments(docs.map(doc => ({ _id: doc._id, _rev: doc._rev, _deleted: true })))
  const failed = results.filter(result => result.error && result.error !== 'not_found')
  if (failed.length > 0) {
    throw new TaskConflictError(`The task could not be deleted completely (${failed.length} documents changed meanwhile). Please try again.`)
  }
}
