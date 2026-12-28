---
status: accepted
---

# 0223 — A run again is a new flow run whose kept steps are copied from the earlier run

A restart plays a run again from the snapshot it was frozen with, inside that same run ([ADR-0216](0216-a-failed-step-stops-its-flow-run-which-the-user-retries-skips-restarts-pauses-or-stops.md)), and sets aside restarting from the flow file as it is now. A user who changed a later step of a flow wants that: the flow as it reads today, without paying again for the leading steps that did not change.

**A run again is a new row of `flow_run`, in the same task.** It is frozen from the flow as it reads today, at the base or the local copy the user picks, as any launch is. The earlier run is not touched: its status, rounds and step runs stay as they ended, so its history, its Insights counts and its choose step keep reading the same. The runs of one flow in a task are told apart by their run number, given by the order they started.

**A kept step is a copy of the earlier step run, in the new run.** `RunAgainDomainService` compares the two snapshots step by step and keeps the leading steps that succeeded in the earlier run and whose definition did not change, nor the value of an input they read ([ADR-0318](0318-a-flow-sets-the-labels-of-its-task-and-the-last-writer-wins.md)). Each one is copied into the new run with its status, step outputs and answer, with no session, and its input records `keptFrom`, the earlier step run it comes from. A kept step never plays: it does not open a session, notify, or run a script, so an external effect it had is not done twice. The new run then starts on the first step that is not kept, as a launch starts on its first step.

**The kept results of another A/B are a JSON column of the run.** Another A/B runs a foreach step over a flow input again with only the checked variants; each unchecked variant that already ran keeps its step outputs. They are stored in `flow_run.kept_results`, each with its place in the new list, and the foreach step hands them on with the outputs of the variants it ran, so the choose step after it compares them all and the engine has no A/B of its own. A JSON column fits here: [ADR-0202](0202-a-flow-run-is-a-record-of-its-steps-and-events.md) set aside JSON for the steps and events because a status query or an Insights count must read them, and these outputs are read only with their run, never counted or queried.

**The worktree stays as it is.** Resetting it to the end of the last kept step needs a ref recorded at the end of each step, which no step run holds yet; a run again starts on the worktree as the earlier run left it, and the dialog says so.

Set aside: playing again inside the earlier run, which would mix two snapshots in one run and change its history; pointing at the earlier step runs instead of copying them, which would make every read of a run follow links to other runs; running kept steps again with a flag that skips their effects, which leaves each script to tell a real run from a kept one.
