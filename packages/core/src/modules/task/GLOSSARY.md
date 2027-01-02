# Task

A task is one piece of work the user hands to coding agents, listed in the sidebar with its sessions, which the session module keeps. `CreateTaskCommand` keeps a new task at the top of the list with its first session, then has the worktree module make its worktree; the labels it is given are refused before anything is written when one breaks the grammar of `@repo/sdk/label`, and handed to who keeps them with `TaskLabelsAskedEvent` once the task is saved, with those its flow sets, as `AddSessionCommand` does for a flow started in a task; `RetryWorktreeCommand` has the worktree module make again the worktree of a task whose first try failed, or give its checkout worktree to a checkout task left without one, which the flow module knows by its [Flow conversation](../flow/GLOSSARY.md) (ADR-0236); it refuses an archived task, a task no worktree was ever written down for that is not such a checkout task, one on a repo that is not known for sure, and a **Picked-up task**, whose worktree is made by the pick-up; `ListTasksQuery` reads the tasks in their manual order and `MoveTaskCommand` moves one of them inside its section, by the rule of `TaskOrderDomainService`, `RenameTaskCommand` gives one of them a new title, `TurnTaskCommand` turns one of them on or off, and `PinTaskCommand` and `UnpinTaskCommand` pin or unpin one of them, all through the task list (`TaskListPort`). A task turned off has `SessionService` turn its sessions off and reap them, then publishes `TaskStateChangedEvent`, as a task turned on does once its state is kept, for the modules that apply it, and a turn on asked for a task already on keeps it as it is and publishes `TaskRelaunchAskedEvent`, so the script module runs `launch` again when nothing of the task runs since the app opened (ADR-0114); a task that is off turns back on when one of its sessions does, on `SessionTurnedOnEvent`, and a task still titled by its prompt takes the short title of the session born of it, on `SessionTitledEvent`; `TaskService` tells any of them whether a task is on or off, an archived task being off. `TaskService.turnOffLeftOn` keeps off in one write the tasks left on when the host starts, and `TaskService.finishTurnOff` publishes the `TaskStateChangedEvent` of one of them, which any other turn of the task publishes first; `TaskService.turnOnUnfinished` turns back on, when the host closes, those whose event still waits (ADR-0270). `TaskService.restore` puts an archived task back on top of its section, off, and `TaskService.turnOn` turns a task on and tells whether it did, for a restore (ADR-0091); a restored task is announced with `TaskRestoredEvent`. `TaskService.archive` archives a task once, with the count of its documents: it turns its sessions off and announces it off when it was on, and a session that turns on for an archived task is turned off again instead of turning the task on (ADR-0090). `ListArchivedQuery` reads the archived tasks of one space, an attached organisation or Personal, and the archived sessions of its live tasks, apart from the task list, so two organisations on one repo never see each other's archives; it leaves out those an `ArchivedRunSource` claims, which are listed elsewhere (ADR-0294). A task is a row of a synced table, which `StoredTaskListService` reads. `TaskOrganisationService` saves a new task, moves one to an organisation and returns those of an organisation left to Personal one after the other, reading the owner in its turn, so a task never stays under an organisation left meanwhile (ADR-0183). At start-up, `TaskCutLaunchService` deletes the runs and the sessions of a launch the app stopped in before its task was kept, and marks interrupted the worktree of a task whose worktree was never begun, so the user can retry it (ADR-0247); `TaskService` gives a task the branch of its ready worktree when the host stopped before the task kept it, and `TaskBranchService` the branch its worktree is switched to, on `WorktreeBranchChangedEvent` (ADR-0282).

A task or a session whose prompt starts with a flow's token is created through `FlowService.expand` (ADR-0160): the task and its first session take the title of the launch in place of the prompt, the task the flow's own **Flow title** when it has one, numbered by `TaskTitleDomainService` when another task of the list has it, a picked-up one included, its first session the flow's permissions and its first step, whose prompt titles that session (ADR-0187), and the task module creates that session through `FlowService.createSession`, which records the flow run before the session. A caller of `TaskService.create` may give the **Title** itself, for a task nobody writes a prompt for: it goes before the flow title, takes no number when another task has it, and no short title replaces it. `TaskService.startChoice` gives the **Start choice** of a task started with no page, by the rule of `@repo/sdk/start-choice`, which New task applies too.

`ChangeFlowCommand` and `NewFlowCommand` open a [Flow conversation](../flow/GLOSSARY.md): a Personal **Checkout task** whose first session asks the agent to change a flow or to write a **New flow**, on the repo's own checkout for a project flow and in `~/.verdikt`, with no repo, for a personal one, and which the flow module records (ADR-0218, ADR-0219, ADR-0259). `WriteToolCommand` opens a [Tool conversation](../tool/GLOSSARY.md) the same way, which writes a tool or changes one. `ListTasksQuery` answers the flow and the tool conversations apart from the tasks, and `TaskService.returnToPersonal` gives back to Personal those a version before wrote in an organisation. `GetSessionAdditionsQuery` gives the **Session addition** of each of these kinds of session and of a flow step, written by the same builders as the text sent, with each field and condition in braces, for Settings, each part placed in the session's system prompt or its first message.

`TaskService.pickUp` keeps a **Picked-up task** in the host's `picked_up_task` table, never in `task`, under the id of the member task it comes from, then has the worktree module make its worktree with the [Locked copies](../team/GLOSSARY.md) the team module reads (ADR-0133). `ListTasksQuery` lists it with `pickedUp: { memberName }`, in its own state and not pinned, for the sidebar's "Teammates' tasks" group, and offers no rename, pin, archive or move for it; `TaskService.pickedUp` lists the picked-up tasks, `TaskService.isPickedUp` tells whether a task is one, so a [Scan](../shareable-document/GLOSSARY.md) leaves it alone and nothing of it reaches the server, `TaskService.retitlePickedUp` gives it the member task's new title, and `TaskService.lockOf` gives the terminal its lock: the absolute path of its locked task folder, the member task's own task folder, or a refusal once it is put down or ended, and no lock for any other task. `TaskService.putDown` puts a picked-up task down: it turns off with its sessions and its row, kept with its worktree and sessions, leaves the task list until `TaskService.pickUp` takes it up again, turned on. One that was on when this device left its organisation is forgotten turned off, so its scripts and servers stop. One forgotten with the organisation this device left is picked up again in the worktree it kept, never a second one, while the member task still names a task folder; with none named, it gets a new worktree and the one it left stays on the disk untouched. A worktree whose folder is gone is recreated on its kept branch; while git cannot, the pick up is refused with `PickedUpWorktreeNotReadyException` and its cause, and no other branch is started. Once the branch itself is gone, a task put down stays refused, and one forgotten with its organisation gets a new worktree. A picked-up task keeps a state of its own on this device, which `TurnTaskCommand` turns on or off as for a task of mine and a session turning on turns back on, and which `TaskService.stateOf` and `TaskService.turnedOnIds` read (ADR-0184). `TaskService.followMemberTask` keeps the state of the member task a picked-up task comes from; once it is archived or gone, the picked-up task is an **Ended picked-up task** and turns off (ADR-0145, ADR-0184).

## Language

**Task**:
One piece of work the user asked for, which groups the sessions that carry it out.
_Avoid_: job, ticket, issue, thread

**Pinned task**:
A task the user set apart from the others, in the pinned section, until the user unpins it (ADR-0064).
_Avoid_: favourite, starred task

**Title**:
What a task is read by: the first non-empty line of its prompt, cut at 120 characters, then the short title of the session born of that prompt, when it has one, or the words the user renamed it to; a task started on a flow with a [Flow title](../flow/GLOSSARY.md), or with a title given to it, keeps that one until the user renames it.
_Avoid_: name, subject, label

**Start choice**:
The model, the effort, the permission mode and the fast mode a new task starts with when nobody picks others: those the preferences keep, the effort and the fast mode narrowed to what the model takes, and whether the agent still offers that model.
_Avoid_: default settings, launch options, session defaults

**Position**:
Where a task stands in the one manual order of all tasks, which each section reads in turn (ADR-0064).
_Avoid_: rank, index, sort key

**Section**:
The pinned tasks or the other tasks, each read in the manual order the positions give, inside which a task moves.
_Avoid_: category, bucket

**State**:
Whether a task is on, running what it needs, or off, with nothing running and its worktree and branch kept. A picked-up task has its own, kept only on this device (ADR-0184).
_Avoid_: status, power, paused

**Turn**:
The change of a task from on to off, or from off to on.
_Avoid_: toggle

**Archived**:
A task put away at a date, by the user or by a run that succeeded (ADR-0294), which stays off, with its sessions off, until the user restores it, which the archive module calls a [Restore](../archive/GLOSSARY.md) (ADR-0089, ADR-0090, ADR-0091).
_Avoid_: deleted, closed, hidden, done

**Outbox entry**:
A task written while this device is attached to an organisation, waiting for its server (ADR-0096).
_Avoid_: pending task, queued change, mutation

**Outbox target**:
The organisation an **Outbox entry** waits for, while this device is attached to one (ADR-0096).
_Avoid_: sync flag, online switch

**Checkout task**:
A task whose worktree is the repo's own checkout, on the branch it is on, or the user's flow folder for a personal flow: the task under a flow or a tool conversation, which no list of tasks shows, or the launch of a checkout flow, listed like any other task (ADR-0218, ADR-0249, ADR-0259).
_Avoid_: in-place task, local task

**Session addition**:
The text Verdikt adds, after the agent instruction, to one kind of session only: a flow step, a flow conversation that changes or writes a flow, or a tool conversation that changes or writes a tool.
_Avoid_: type prompt, session prompt, template

**Picked-up task**:
A member task this device picked up to work on, under the member task's id, kept only on this device with a state of its own and never sent to the server (ADR-0133, ADR-0184).
_Avoid_: taken-over task, forked task, borrowed task, colleague task

**Ended picked-up task**:
A **Picked-up task** whose member archived or removed the member task it comes from, turned off, its sessions off and readable, none able to start (ADR-0145, ADR-0184). It refuses sessions from the moment its end begins, as does one put down or forgotten with its organisation.
_Avoid_: closed task, orphaned task

**Move to an organisation**:
The change of a Personal task of mine, neither picked up nor a flow or tool conversation (ADR-0259), into a task of one connected organisation, keeping its id, threads, comments and documents, which the sync module has follow it, and which its Return takes back (ADR-0286). Unlike a move of its **Position** in a **Section**, it changes the space the task is in, which `TaskAggregate.spaceOf` alone decides: Personal while the organisation it is written under is not one this device is attached to (ADR-0183).
_Avoid_: share, transfer, publish
