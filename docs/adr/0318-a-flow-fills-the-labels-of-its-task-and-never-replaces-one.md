---
status: accepted
---

# 0318 — A flow fills the labels of its task and never replaces one

A flow often knows what its work is for: the client is asked at launch, or a step reads it in a ticket. The `labels:` of its file put that on the task, whose labels belong to the whole task ([ADR-0301](0301-a-label-belongs-to-the-task-and-the-label-module-learns-of-tasks-by-events.md)).

**A flow, a step or an agent fills an empty key and leaves any other value alone.** A label moves the whole cost of a task from one client to another, past work included, so only a person makes that change. A run may still correct what it wrote itself, until a person sets the key.

**The server holds the same rule.** A device may not have pulled yet the label a colleague set, and see an empty key. So the server writes a label whose origin is not a person only on an empty key, or over the one the same flow, step or agent of the same member wrote. The device reads back the label that was kept, and shows its own as found. No server that takes labels lacks this rule: one that does not name the `labels` feature is sent none ([ADR-0319](0319-a-device-sends-the-label-keys-that-changed-and-its-waiting-change-wins-over-a-pull.md)).

**A label a person removed stays removed for the rest of the run.** A step that plays again finds the key empty, and writes nothing when the run already had a value for it. Running the flow again is a new run: it fills the empty keys, from its file and from the steps it keeps.

**A value that was not written is shown, not lost.** It stays beside the labels of the task as a **Found label**, with one press to take it and one to keep the current label. An agent is told the value that is there instead, since it can say so.

**Before a second flow starts in a task, the app asks when it already knows the labels differ:** start a new task, change this one, or cancel. That question is the app's alone; the host only fills, so a start with nobody to answer never waits.

**The flow and the task modules do not know the label module.** The labels of a launch travel in `TaskLabelsAskedEvent` and those a step finds in `FlowLabelsFoundEvent`, so a label that cannot be written never stops a run.

Set aside: a label required before a launch, because no label is ever mandatory; the last writer wins, which would move costs with nobody deciding it; `labels:` on a step, which would read as a label of the step.
