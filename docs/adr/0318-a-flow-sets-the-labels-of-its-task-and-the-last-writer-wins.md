---
status: accepted
---

# 0318 — A flow sets the labels of its task, and the last writer wins

A flow often knows what its work is for: the client is asked at launch, or a step reads it in a ticket. The `labels:` of its file put that on the task, whose labels belong to the whole task ([ADR-0301](0301-a-label-belongs-to-the-task-and-the-label-module-learns-of-tasks-by-events.md)).

**Labels have no priority.** A person, a flow, a step and an agent all set labels, by one rule: the value written last is the one the task has, and the same value written again changes nothing. The **Origin** of a label says who set it, and decides nothing. The server has the same rule for every origin ([ADR-0319](0319-a-device-sends-the-label-keys-that-changed-and-its-waiting-change-wins-over-a-pull.md)).

**A flow sets the labels of its file when it starts, and when it runs again.** They come after the labels a person gave the new task.

**A step sets its label once, when it ends well.** Not when it returns the value, nor each time the run is read or saved: a run reopened after a restart, or an event told twice, would undo what a person changed since. The run compares the steps that had ended well when it was last saved with those that have now, and tells only the new ones. A step played again that ends with the same value does set it again. A step kept by a run again did not play, so it sets nothing.

**An agent is told the value it replaced**, and `verdikt label set` prints how to undo it. Neither asks first, and neither does `label remove`: they change one task. `label rename` and `label hide` still ask, since they reach many.

**Before a second flow starts in a task, the app asks when it already knows the labels differ:** start a new task, change this one, or cancel. That question is the app's alone, and only starts the flow or not; the host sets the labels, so a start with nobody to answer never waits.

**The flow and the task modules do not know the label module.** The labels of a launch travel in `TaskLabelsAskedEvent` and those a step finds in `FlowLabelsFoundEvent`, so a label that cannot be written never stops a run.

The trade-off: a flow can move the whole cost of a task from one client to another with nobody deciding it.

Set aside: a flow that only fills an empty key, with the value it found shown beside the label for a person to take or leave. It gave people a rank above flows that nobody asked for, a line to answer in each task, and a rule to hold in three places, the server included. Also set aside: a label required before a launch, because no label is ever mandatory; `labels:` on a step, which would read as a label of the step.
