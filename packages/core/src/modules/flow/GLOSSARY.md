# Flow

A flow runs skills of Claude Code, one per step, each in its own session of the task. It is a YAML file, `.yaml` or `.yml`, under `.verdikt/flows/` of a repo or of the user's home (ADR-0164, ADR-0165), or under `flows/` of the organisation plugin (ADR-0162), read through `FlowDiskPort`. `FlowResolutionDomainService` lists the flows a repo offers and tells whether each can run, and `FlowExpansionDomainService` turns a prompt that starts with a flow's token into the launch of its first step. `FlowService` is what the task module calls to start a flow in a new session, and it writes the flow run with it (ADR-0160), each step with its step args or the text the flow was launched with (ADR-0178). Each next step is a step start, which creates a new session of the task with a fresh conversation and turns the previous one off (ADR-0175): `StepAdvanceService` starts it when a step that goes on by itself ends its reply with the step-done marker (ADR-0161), and `NextStepCommand` when the user asks for it. The Flows tab lists and reads the flow files through `FlowCatalogService`, which watches the flow folders through the file-watcher module (ADR-0163). A project flow is read at the base ref of its repo, which `RepoService.baseFiles` gives, and a working-tree file missing from it or different is a local draft; the catalog reads again when the base moves, on `RepoBaseMovedEvent` or a change of the ref's file (ADR-0190). Every flow is read-only in Verdikt (ADR-0164): the detail of a flow whose file GitHub serves links to it there, and `OpenFlowCommand` opens any other flow's file in the user's default editor.

## Language

**Flow**:
A named, ordered list of steps, each calling one skill in its own session of a task.
_Avoid_: workflow, pipeline, chain, recipe

**Flow token**:
The `/<name>` a prompt begins with to start a flow, `/<namespace>:<name>` for an organisation flow.
_Avoid_: flow command, slash name

**Flow defaults**:
The model, effort and permissions a flow sets for every step; a step's own model or effort wins over them, and they win over the choices of the New task bar.
_Avoid_: flow settings, base settings

**Flow group**:
The flows of one folder: the organisation's, one repo's, or the user's own.
_Avoid_: flow section, flow category

**Step**:
One link of a flow: a skill called with its step args, or the text the flow was launched with, and its own model and effort when it overrides the flow's.
_Avoid_: stage, phase

**Step args**:
The text a step calls its skill with instead of the text the flow was launched with; each `$ARGUMENTS` in it stands for that text.
_Avoid_: step input, parameters

**Transition**:
What ends a step and starts the next one: the step either goes on by itself or waits for you.
_Avoid_: trigger, gate

**Goes on by itself**:
The transition of a step whose next step starts once its reply ends with the step-done marker, with no click.
_Avoid_: auto-advance, automatic, autopilot

**Waits for you**:
The transition of a step whose next step starts only when the user clicks Next step, the default one.
_Avoid_: manual, pause, checkpoint

**Step-done marker**:
The fixed line Claude Code ends its reply with to say its step is done.
_Avoid_: done tag, completion signal, sentinel

**Flow run**:
One step of a flow as one session plays it, from the flow as it was launched, until it hands over to the next step's session.
_Avoid_: execution, flow instance, flow state

**Hand-over**:
The moment a flow run gives way to the session of the next step; a run handed over moves no further, and its session links to the next one.
_Avoid_: handoff, transfer, next link

**Flow snapshot**:
The flow as it was when its run began, with each step's args as written and its model and effort resolved.
_Avoid_: flow copy, frozen flow

**Organisation flow**:
A flow the organisation shares through its organisation plugin, offered in every repo under the organisation's namespace and changed by a pull request on the plugin repository. It calls only organisation skills.
_Avoid_: team flow, shared flow, plugin flow

**Project flow**:
A flow that belongs to one repo and is shared with it, read at the repo's base ref, changed in that repo like its code, and calls the project skills of that repo and the organisation skills, never a personal skill.
_Avoid_: repo flow, local flow

**Personal flow**:
A flow that belongs to the user, changed in its own file, offered in every repo, which wins over a project flow of the same name. It may call the personal skills, the organisation skills and the project skills of the repo it runs in.
_Avoid_: user flow, global flow

**Local draft**:
A project flow whose file in the repo's working tree is missing from the base ref or differs from it, so a task's worktree may not have it (ADR-0190).
_Avoid_: draft flow, unmerged flow

**Flow source**:
Where a project flow was read: the base ref and its commit, or the working tree when the repo has no base ref (ADR-0190).
_Avoid_: origin, flow location

**Launchable**:
Said of a flow whose file the format accepts and whose every step is a skill the repo offers, so its token starts it; a flow that is not stays listed with its flow problem.
_Avoid_: runnable, valid, enabled

**Flow problem**:
Why a flow is not launchable and, when the fault lies in its file, where in the file it lies, or both files when a folder holds its `.yaml` and its `.yml` file (ADR-0165, ADR-0173).
_Avoid_: error, flow error, validation error
