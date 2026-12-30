---
status: accepted
---

# 0336 — A tool call keeps the organisation it was made in

Two organisations can work on the same git repo from one device. The tool calls were kept by repo and tool only, so the Tools page of one organisation listed the runs, values and logs of the other, and a step test filled its inputs from the last run of the flow, whatever organisation its task belonged to. Each space must stand alone, as the automations already do.

**A tool call keeps the organisation it was made in.** `tool_call.org_id` holds the organisation of the caller's task when the call opens, or, for a person, the organisation shown. A migration fills it for the calls kept before, from their task; those of a person stay without one and read as Personal. The column holds the organisation as it was, not the space: whether it is attached is read each time, so an organisation this device leaves turns its calls into Personal ones, as it does its tasks.

**The page asks for one space; the command reads every space in one call.** `tool.calls`, `tool.lastCalls` and `tool.watchCall` take an `orgId`, which the page gives from the space it shows, the way `automation.list` does. A call outside that space is not listed, and watching it answers that it is not kept, so its id alone reads nothing. The `verdikt` command speaks for the person who owns every space: `tool.callsInEverySpace` and `tool.lastCallsInEverySpace` read the calls of every space at once, each marked with its space, as `task.archivedInEverySpace` and `automation.archivedInEverySpace` do for the archives, so a list costs one read however many organisations are attached. To follow a call, it asks `tool.spaceOfCall` for the space the call is in, then watches it there. The tool module follows its calls without that check, for a flow's tool step and a tool command.

**The 100 calls kept are counted per organisation.** Pruning one tool's calls in one organisation never removes those of another, so a busy organisation cannot push the history of a quiet one out.

**A task that moves takes its calls along.** On `TaskMovedToOrganisationEvent` and `TaskReturnedToPersonalEvent`, the tool module gives the task's calls its new organisation, so they show where the task now is.

**A step test reads its inputs from a run of the space shown.** `FlowRunRepository.latestOf` is told which tasks to keep and skips the runs of the others, page by page, so a run of another organisation never fills the form. `script.testStep` and `flow.prepareStepTest` take the `orgId` of the space shown.

**The tool module asks the task module, as the flow module does.** The tool module reaches only its own tables, so it is told at boot, through `ToolService.tellSpacesWith`, the space shown, the organisation of a task and the space of some organisations, which the task module answers with `TaskService.spaceOf`, the one rule for whether an organisation is still attached; the flow module is told, through `FlowService.placeTasksWith`, which of some tasks are in a space. Neither joins the task table.

Set aside: storing the space rather than the organisation, which would need rewriting every call when an organisation is attached or left; one history per repo shared by every organisation, which is the leak this closes; scoping `tool.stop` and the step test kept in memory, which name a call or a step the page already reached through a scoped list.
