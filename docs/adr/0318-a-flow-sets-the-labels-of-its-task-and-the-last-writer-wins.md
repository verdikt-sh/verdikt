---
status: accepted
---

# 0318 — A flow sets the labels of its task, and the last writer wins

A flow often knows what its work is for: the client is asked at launch, or a step reads it in a ticket. The `labels:` of its file put that on the task, whose labels belong to the whole task ([ADR-0301](0301-a-label-belongs-to-the-task-and-the-label-module-learns-of-tasks-by-events.md)).

**Labels have no priority.** A person, a flow, a step and an agent all set labels, by one rule: the value written last is the one the task has, and the same value written again changes nothing. The **Origin** of a label says who set it, and decides nothing. The server has the same rule for every origin ([ADR-0319](0319-a-device-sends-the-label-keys-that-changed-and-its-waiting-change-wins-over-a-pull.md)).

**A flow sets the labels of its file when it starts.** In a new task they come after the labels a person gave it.

**A flow whose file writes another value than the one of the task cannot start in that task.** The value is part of the flow, so its work belongs to another task. The host refuses the start with `FLOW_START.NEEDS_OWN_TASK`, for the app, an agent and the `verdikt` command alike. The app says why and offers one button, which starts the flow in a new task from the same branch, with everything typed but the secret inputs, which the New task page asks for again; the command gives the `verdikt task new` line. The same value, or a key the task lacks, starts as usual.

**An input nobody filled takes the value of the task**, which keeps its label, so the steps work for the client the task is for. An input that cannot take that value keeps its own default, and the label still stays. A value given to the input, in the app, by an agent or with the `verdikt` command, is a choice: it replaces the label. The host holds this rule too.

**A flow that runs again never changes a label its task has.** It writes only those the task lacks. An input that feeds one takes the value the task has now, whatever the earlier run was for, and the app first asks whether that is right; the other answer starts the flow in a new task, with what the run was given, its secret inputs asked again. Such a change is enough to run the flow again, though its file did not change: the steps the input reaches play, and all of them when none says it reads it. When the file writes another value, or the input cannot take the one of the task, the host refuses as it does at a start.

**A step sets its label once, when it ends well.** Not when it returns the value, nor each time the run is read or saved: a run reopened after a restart, or an event told twice, would undo what a person changed since. The run compares the steps that had ended well when it was last saved with those that have now, and tells only the new ones. A step played again that ends with the same value does set it again. A step kept by a run again did not play, so it sets nothing.

**An agent is told the value it replaced**, and `verdikt label set` prints how to undo it. Neither asks first, and neither does `label remove`: they change one task. `label rename` and `label hide` still ask, since they reach many.

**The app shows the value of the task before a second flow starts, and asks only when a person changes it.** The input of the label is filled in with the value of the task. Another value, in the field or after the token of the flow, asks for a confirmation that names the key and both values, and says the change is for the whole task, its costs included. That question is the app's alone: an agent or a command has already chosen, and a start with nobody to answer never waits.

**The flow and the task modules do not know the label module.** The label module hands the flow module a reader of the labels of a task. The labels of a launch travel in `TaskLabelsAskedEvent` and those a step finds in `FlowLabelsFoundEvent`, so a label that cannot be written never stops a run.

The trade-off: a step can move the whole cost of a task from one client to another with nobody deciding it.

Set aside: one question for every second flow with another label, to start a new task or change this one. For an input, the value of the task is the right one until a person says otherwise; for a value written in the file, only a new task is. Also set aside: a value written in the file that gives way to the one of the task, because the flow would then run under a label its file contradicts.

Also set aside: a flow that only fills an empty key, with the value it found shown beside the label for a person to take or leave. It gave people a rank above flows that nobody asked for, a line to answer in each task, and a rule to hold in three places, the server included. Also set aside: a label required before a launch, because no label is ever mandatory; `labels:` on a step, which would read as a label of the step.
