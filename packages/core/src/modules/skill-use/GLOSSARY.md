# Skill use

Writing down, on this device, each skill a session calls. `SkillUseService` hears `SessionSkillCalledEvent`, which the session module publishes for each **Skill call** its hook reports carry, and `SessionStepStartedEvent`, which it publishes once the program of a flow step runs, whose skill the flow gives whatever its agent, the same call told again by a hook report being left out (ADR-0330), and appends one line to `skill-uses.jsonl`, next to the host's database: who called it, which skill and at which **Skill level**, in which flow step, repo, task, session and conversation, with which model and effort. Nothing waits for it: the hook report that carried the call answers at once, and a line that cannot be written is logged and lost. `SkillUseLineDomainService` turns a skill use into its line and reads a line back, a versioned JSON line (`versionedJson`) whose level and caller are the `SKILL_LEVELS` of the skill module and the `SKILL_CALLERS` of the session module, and `SkillUseFilePort` appends a line and reads the complete lines from a byte offset; a line a stop cut short stays a line of its own, which no reader takes for a skill use. `SkillUseUploadService` then sends the shared skill uses to the organisation's server when it offers the `skill-uses` feature, in batches of 500 that `SkillUseBatchService` reads from the file. It keeps in memory how far the skill uses and the flow step starts each got, and saves the lower of the two as the **Skill use upload** of that organisation, so one kind the server refuses never holds back the other. A batch refused as invalid is asked again by halves until one line is refused alone, which stays on the device, with a warning that names it, once the server took another line of its kind in the same round; until then its kind waits and loses nothing. A round sends at most 64 requests for each kind, and the next one goes on from there. A line a newer Verdikt wrote stops the batch before it, with a warning, until this device runs that version. It sends while the usage is sent to that organisation and its server has room for it, asked before each batch, and reads the file from its start once when the usage is turned on or becomes required, the server ignoring what it has (ADR-0355). It reads nothing before the sync engine has attached this device to that organisation and moved its tasks under it, which `SyncService.isAttached` tells, and tries again on `SyncOrganisationAttachedEvent`, so a use is never judged against the organisation its task is about to leave. `SkillUseSharingDomainService` says which uses are shared, by the organisation the task is in now, or was in when it was deleted, and by the one its line names only when the device knows no such task; the server module's adapter leaves out of a batch, and names, each use that does not fit the shared skill use contract or that the server would refuse as personal, which stays on the device with a warning that names it (ADR-0181). The same file holds a **Flow step start** for each step `FlowService` starts, which `SkillUseService` hears as `FlowStepStartedEvent`: from version 2, each line says by its `kind` whether it is a skill use or a flow step start, and a line of version 1 is a skill use. The upload sends the shared flow step starts beside the skill uses when the server offers the `flow-step-starts` feature, and otherwise leaves them behind with a log of their number (ADR-0203).

## Language

**Skill use**:
One call of a skill by a session or by the flow step it plays, as the device records it, with who called it and where (ADR-0181).
_Avoid_: skill event, usage record, telemetry

**Caller**:
Who made a session call a skill: a person who typed it, the flow whose step prompt named it, or the agent that called it on its own.
_Avoid_: source, origin, trigger

**Shared skill use**:
A skill use of an organisation task, at the organisation or project level, as it leaves the device for that organisation's server (ADR-0181).
_Avoid_: exported skill use, public skill use

**Skill use upload**:
How far the device has sent its skill uses to one organisation's server (ADR-0181, ADR-0355).
_Avoid_: skill use cursor, sync position

**Flow step start**:
One step of a flow run starting, as the device records it next to the skill uses, with its flow, run, step and number of steps, shared like a skill use so the server can tell a run reached its last step (ADR-0203).
_Avoid_: step start, step event, step use
