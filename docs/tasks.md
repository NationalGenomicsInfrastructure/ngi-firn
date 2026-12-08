# Firn Tasks: concepts, lifecycle and roles

In the Firn application, a task is a shareable checklist of work - mostly for the lab. It could be a whole protocol, but the typical use case is a collection of inventory items that needs to be physically handled. Tasks allow creating plans at your desk and carry them out with gloves on without any or only a brief computer interaction. The realization is simply confirmed afterwards.

A task consists of one or multiple steps. A step is either an inventory action (`checkout`, `return`, `move`, `locate`, `place`, `consign` or `dispose` one object) or a free-text ToDo. Steps have a checklist order and can depend on other steps of the same task.

Planning the steps of a task moves nothing in the inventory yet. Somebody else may still use the space for another purpose, in which case a different destination is proposed. To carry out steps, someone activates the task. Now the activation reserves the objects and destinations involved, so nobody else can work on them and the inventory record changes when the physical work is confirmed.

## Task lifecycle

When you create a task, it is a `draft` by default. You can add steps to it now or later, until it is complete. Then you can finalize the task, which means others can potentially see and claim the  `open` task for execution.

As soon as a task shall be executed in the near future, it must be activated by a responsible person. Draft tasks cannot be activated yet, so it is important to finalize them first. Through activation, actual reservations are made in the inventory and work can begin. After activation, every step can be `completed` or `skipped` individually, with the technical statuses `held` and `needs_reconciliation`. The former is relevant if the step depends on a prior step not yet executed and the latter if the de facto state in the freezer does not correspond to the logged state of the database.

An activation can also be cancelled, in which case its unperformed steps return to `planned` and the task stays `open`, unless the owner cancels the task as well.

### Completion

An open task becomes `completed` by itself (with `completedAt`) once none of its steps is open, no activation is live, and at least one step was completed. This is checked whenever an activation closes and when inventory deletion cancels steps (`completeTaskIfDone` in `stepState.server.ts`). A task whose steps were all skipped or cancelled stays open: nothing was done, so the owner decides whether to cancel it.

### Cancellation

Cancelling calls the task off. It is refused while an activation is still live (`active` or `needs_reconciliation`), so that activated work has to be dealt with first. A cancelled task cannot be reopened, activated or claimed. Its open steps are cancelled with it (note "Cancelled together with its task."). Objects the task registered but never received stay in the inventory as `awaiting_placement` until the task is deleted.

### Archive and deletion

There is no archived state. The **Archive** page (`/tasks/archive`) lists the closed tasks you own or are responsible for, in two columns: completed ones by completion date and cancelled ones by cancellation date, newest first.

A task is not kept forever: items and containers carry their own action log, which records who did what. The owner can delete a draft or a closed task from its page. An open task has to be cancelled first, and live activations block the deletion. Deleting removes the task with its steps, activations and operation records, and the objects its `place` steps registered that are still `awaiting_placement`. Objects that were received stay. The task document is deleted last, so an interrupted deletion can be repeated and finishes the cleanup.

### Task lifecycle in detail

```text
            finalize                 (all work done)
  draft ───────────────> open ─────────────────────> completed
    │                      │
    │ cancel               │ cancel
    └──────> cancelled <───┘

  delete: from draft, completed or cancelled
```


## Planning in the inventory

The owner of an unfinished task can press **Record inventory actions as steps** below the steps table. The inventory pages then show an amber banner naming the task, with its steps and a **Done** button. The banner belongs to one browser tab and survives a reload. Other tabs, and every other page of the application, stay live.

While the banner is shown, what is done on the inventory pages is added to the task as steps instead of being carried out, so nothing is moved. Writing to the inventory is refused on those pages: a control that cannot plan its change yet shows an error rather than changing anything. The scanner page `/scan` is the exception, because it is the live interface: it keeps applying what is scanned, and says so while a task is being planned.

**New items and containers** can be part of a plan. Submitting **Add item** or **Add container** while planning registers the object as expected (`awaiting_placement`, with its barcode) and adds a `place` step to the chosen parent. This is the one thing planning writes to the inventory. A container planned this way can be filled by the same task: it is offered as a destination, and every step putting something into it depends on the step that places it. Removing the `place` step deliberately does not delete the object, because a step can be removed by mistake and a label may already be printed. It stays registered as expected: whoever comes across it can search for it, see that it has no position yet and place it directly.

Planning ends with **Done**, or by itself when the task can no longer be planned (it was cancelled or deleted).

## Activation lifecycle

An activation is one person's commitment to carry out a task with a chosen set of steps. A task can have several activations, one after another or at the same time on different steps.

```text
                 all steps resolved
  active ─────────────────────────────────────> finished or cancelled
    │                                                   ^
    │ cancel the activation,                            │ reconcile
    │ with some work already done                       │
    └─────────────> needs_reconciliation ───────────────┘
```

### Starting one

The owner or a responsible user picks planned steps of an open task. Unfinished prerequisites are added automatically, as long as they are still `planned`. A prerequisite that was skipped or cancelled, or that is held by another activation, blocks the activation.

Activation succeeds for all selected steps or for none. It is refused if an object is already reserved by another activation, if a destination cannot take the object, is at another temperature or has no free room, if the inventory would reject an action in the object's status (for example moving a lost object, or putting something into a box that is not stored), or if an object does not have the status the step expects. Statuses are followed through the selected steps in the order they would be carried out, so "check out, then return" can be activated together. If an object or destination has been deleted, the affected steps are cancelled and you have to activate the rest again.

The selection can be previewed first (`tasks.activations.preview`). The preview changes nothing. It lists the steps that would be activated and why (selected, prerequisite, follow-up), the grid cell Firn would pick, and every problem, each with the ways out: let Firn pick a cell, choose another cell, choose another destination, or leave the step out. Leaving a step out also drops the selected steps that depend on it. A reserved object is shown with the name of whoever holds it, but not their task.

Whoever activates, owner or responsible, may override a destination for this activation. Another box or equipment must already be stored, and a cell that another unfinished step of the task asks for cannot be taken. Cancelling the activation restores the plan.

Reservations are checked against what is in the inventory now, so one activation cannot take something out of a full box or cell and put something else in. Activate the removal first.

On success, the selected steps become `held`, their definition is frozen, and the person who activated them is the executor.

### What is reserved

| Reserved | Effect on everyone, including the executor working outside the task |
|---|---|
| The item or container a step acts on | It cannot be edited, moved, located, checked out, returned or disposed |
| A destination grid cell (picked for you if the step names none) | Nothing else can be placed there |
| One unit of a destination's counted capacity | Ordinary placement cannot use it up |

Reservations do not expire. They end when the step is confirmed, skipped or cancelled.

They also have limits. Deleting a reserved object is allowed and cancels the steps that need it, along with the steps that depend on those. Moving the box or rack that contains a reserved object is allowed. So is moving other things into or out of a reserved container.

### Confirming and skipping

Only the executor can confirm or skip steps. Their unfinished activations across all tasks are listed by `tasks.activations.listMine`, most pressing due date first.

Confirming a step performs its inventory action and records who confirmed it, when the work was done, when it was recorded, and how it was reported (`scanner`, `paper` or `online`). The last of these is a label supplied by the client. A free-text step is simply marked done.

Several steps can be recorded in one call (`tasks.activations.record`), each as done or skipped. Steps that are not listed stay held. A request that records a step as done while its prerequisite is neither completed nor recorded as done with it is refused as a whole. Otherwise skips are applied first and the rest in dependency order, with a result per step: one failure does not stop the others, but what depends on it is reported as blocked. Sending the same request again finishes what failed. One source and one time apply to the whole recording.

Skipping records that the work was not done. The inventory stays as it was and the reservation is released. Steps that depend on a skipped step can no longer be confirmed, so skip them too or cancel the activation.

### Cancelling and reconciling

The executor or the task owner can cancel an activation. This requires a reason, and a statement for every unresolved step: was it physically carried out?

| Answer | What happens to the step |
|---|---|
| No | Unless Firn already recorded its inventory change (a confirmation that failed part way), which sends it to reconciliation instead: its reservation is released and it returns to `planned`, as it was before activation (a cell picked by activation is dropped). It leaves the activation and can be activated again. |
| Yes | It becomes `needs_reconciliation` and stays reserved. |

Reconciliation settles the second group. For each step, the executor or owner chooses `completed`, which applies the inventory action then, or `skipped`, which leaves the inventory alone. Either way the reservation is released. If the inventory action fails, the step stays in reconciliation.

### Handing over

The executor of an `active` activation can pass it to the owner or a responsible user, after acknowledging that the recorded progress matches reality. Reservations stay in place. Only the current executor can start a handover.

## Step lifecycle

| State | Meaning | Next |
|---|---|---|
| `planned` | Written down, nothing reserved | `held` by activation, or `cancelled` if its inventory or a prerequisite's is deleted |
| `held` | Part of an active activation | `completed`, `skipped`, `needs_reconciliation`, back to `planned` if its activation is cancelled before it is carried out, or `cancelled` if its inventory is deleted |
| `needs_reconciliation` | Declared done during cancellation, not yet recorded | `completed`, `skipped`, back to `planned` if a repeated cancellation declares it not done, or `cancelled` if its inventory is deleted |
| `completed` | Confirmed | Final |
| `skipped` | Deliberately not done | Final |
| `cancelled` | Its inventory, or that of a prerequisite, was deleted, or its task was cancelled | Final |

A resolved step cannot be returned to `planned`. To redo the work, the owner adds a new step and points any planned step that depended on the old one at the new one. Only planned steps can be edited or removed, and a step that others depend on cannot be removed until those dependencies are changed. A completed or cancelled task allows no step changes at all: no adding, editing, removing or reordering.

### Confirming a receipt

A consignment needs a note naming the recipient. When one is planned, Firn adds a to-do "Confirm receipt of …" that depends on it. The to-do is activated together with the consignment, so the activation stays open until somebody ticks it. It is recorded like any other step, when somebody has heard from the recipient; until then it is simply left out. If it is not wanted, the owner can remove it while it is planned. Removing the consignment removes it too. If the consignment is skipped, skip the to-do as well.

## Roles

A person's role comes from the task itself. Firn decides it in this order:

| Role | How you get it |
|---|---|
| Owner | You created the task, or ownership was transferred to you. There is exactly one. |
| Responsible | The owner assigned you, or you claimed the task. There can be several. |
| Viewer | The owner listed you as a viewer. |
| Public reader | The task is public and you have none of the roles above. |

Each person has at most one of these. The owner is never also listed as responsible or viewer, and someone named as both responsible and viewer counts as responsible. Anyone without a role who tries to read a private task is told it was not found (claiming is an exception, see [Behaviour to review](#behaviour-to-review)). An account that is retired or not allowed to log in has no access, whatever the task lists.

### Who can do what

| Action | Owner | Responsible | Viewer | Public reader |
|---|---|---|---|---|
| Read the task, its steps and activations | Yes | Yes | Yes | Yes |
| Claim an open, unclaimed, public task | No | No | Yes | Yes |
| Give up responsibility | No | Yes, on draft or open tasks | No | No |
| Preview and activate steps of an open task, overriding destinations | Yes | Yes | No | No |
| Confirm, skip, record or hand over steps | As executor | As executor | No | No |
| Cancel or reconcile an activation | Any | Own | No | No |
| Edit title, description, importance, due date | Yes | No | No | No |
| Add, edit, remove and reorder steps | Yes | No | No | No |
| Change visibility, responsible users and viewers | Yes | No | No | No |
| Transfer ownership | Yes | No | No | No |
| Finalize, cancel or delete the task | Yes | No | No | No |

The conditions in the lifecycle sections apply on top of this table.

### The executor

Executor is a role on one activation, held in addition to owner or responsible. Being allowed to work on a task does not let you confirm work a colleague activated: confirming, skipping and handing over belong to the executor alone. The owner's way into someone else's activation is to cancel or reconcile it.

An executor cannot be removed from the task, or give up responsibility, while their activation is live. That lasts until the activation is handed over, finished, or cancelled and reconciled.

### Claiming, releasing and transferring

Claiming makes you responsible. If two people claim at once, one succeeds. A viewer who claims moves to the responsible users.

Giving up responsibility on a private task removes your access to it. The previous owner is not kept on as responsible or viewer after a transfer of ownership, so they lose access to a private task too.

No administrator override exists for tasks. Only the owner can manage a task or transfer it.


## A freezer run from start to finish

1. You create a task. It is a private draft unless you choose otherwise, and you are its owner.
2. You add the steps. On the task page, the toolbar adds to-dos (for example to label a new box), and each planned step can be edited, moved up or down, and removed there.
3. You finalize the task, which makes it `open`.
4. Before going to the freezer, you activate the steps. Firn reserves the tubes and the destination cells, and you become the executor of this activation.
5. You do the physical work.
6. Back at a computer, you record the outcome, all at once or bit by bit, marking each step done or skipped. For work done from a paper list, the recording can be marked `paper` and carry the earlier time at which the work happened. The activation is finished once no step is left unresolved.
7. With all steps resolved, the task completes by itself and moves to the Archive page. You delete it there once nobody needs it any more.

An open task can be activated by its owner or a responsible user. If it is public and nobody is responsible for it, it also appears in the pool of unclaimed tasks.

"Open" covers everything from untouched to nearly worked through. Progress is visible from the step states.
