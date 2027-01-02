# Flow

A flow runs its steps in a task, one after another unless a step's next: picks another (ADR-0208): a skill or a workflow, each in its own session of the task (ADR-0229), or a script or a tool with no session (ADR-0204); `runsInSession` tells the steps that run in a session, a skill step or a workflow step, from the others. It is a YAML file, `.yaml` or `.yml`, under `.verdikt/flows/` of a repo or of the user's home (ADR-0164, ADR-0165, ADR-0273), read through `FlowDiskPort`. `FlowResolutionDomainService` lists the flows a repo offers and tells whether each can run, and `FlowExpansionDomainService` turns a prompt that starts with a flow's token into the launch of its first step. `FlowService` is what the task module calls to start a flow in a new session, or on its first step when that step is a script step, after `FlowStartCheckService` checked the start question was answered, and it records the flow run with it (ADR-0160), then each step run and its earlier attempts in one transaction (ADR-0202, ADR-0247), each step with its step args or the text the flow was launched with (ADR-0178). Each next skill step runs in a new session of the task, with a fresh conversation unless its **Step session** says `reuse` or `fork`, to go on from the conversation of the step played before it, and the previous session turns off (ADR-0175, ADR-0210): `StepAdvanceService` starts it when a step that goes on by itself ends its reply with the step-done marker (ADR-0161), and `NextStepCommand` when the user asks for it; a script step is announced with `FlowScriptStepStartedEvent`, for the script module to run its frozen script, and `FlowService.scriptStepEnded` takes back how it ended (ADR-0204); at start-up, `FlowRunRecoveryService` sets right the flow runs the app left unfinished. The Flows tab lists and reads the flow files through `FlowCatalogService`, which watches the flow folders through the file-watcher module (ADR-0163). A project flow is read at the base ref of its repo, or at its **Start branch** for a new task (ADR-0268), which `RepoService.baseFiles` gives, and a working-tree file missing from it or different makes a local copy of the flow, listed beside the base flow, or a local draft when the base has no such flow, and a base flow whose file the checkout deleted is **Deleted locally**; `SkillService.changedIn` tells the files of its skills that differ, `FlowLocalChangesService` gives the lines of a local copy that do, `FlowLocalFilesService` tells which of them Discard may touch, `DiscardLocalCommand` puts back those the user was shown, and a launch runs the base flow unless it asks for the local copy (ADR-0218); the catalog reads again when the base moves, on `RepoBaseMovedEvent` or a change of the ref's file (ADR-0190). Every flow is read-only in Verdikt (ADR-0164), which only discards a local copy (ADR-0218), deletes a flow through `DeleteFlowCommand` with the scripts only it runs, and has an agent write and change flows in flow conversations (ADR-0259, ADR-0331); for a new flow, `FlowNewService` names its file and records the new flow in `new_flow` until its first launch, for the task module's `NewFlowCommand`, `CreateFlowFileCommand` creates its empty file and opens it in the editor (ADR-0219); `FlowConversationsService` records each flow conversation in `flow_conversation`, for the task module's `ChangeFlowCommand` and `NewFlowCommand`, `FlowCheckService` answers its flow check, and `GetFlowChangesQuery` compares the working-tree file with the file before a conversation and with the base ref, step by step through `StepChangeDomainService` (ADR-0220); `OpenFlowCommand` opens a flow's file in the user's default editor, from the detail of every flow (ADR-0213). `TaskScriptsService` tells the **Brought scripts** of a launch, which the worktree module writes into the task's worktree (ADR-0251). `SkillFreezeService` freezes the **Skill versions** of a launch, and `RunSkillsService` gives each session of a run the plugin folder that holds them, takes it away once the run is over, and has the skill module forget the versions no run names (ADR-0252). `FlowInputDomainService` binds the flow inputs a launch gives, refusing it when one is missing or of no type it takes, and `FlowReferenceDomainService` checks and replaces the references of step args, a step output standing for a labelled data block after the prompt (ADR-0207), which `PromptDataDomainService` writes with each **Value from outside** a prompt reads. `FlowRunRepository` stores a run with `••••` in place of its [Run secret inputs](../flow-secret/GLOSSARY.md), and `RunSecretDomainService` masks them in the items, args and step outputs of its steps. `FlowStepOutputService` records the step outputs a skill step's session writes, and a step run that ends without a required one is a held step, which `EnterStepOutputCommand` and `RerunStepCommand` end. In a version 2 flow, a step's next: picks the step that follows it, which may be an earlier one: `FlowRouteDomainService` checks every next: when the flow is read, and the flow run follows it after each step, waiting on a route stop that `RerunStepCommand` or `OneMoreRoundCommand` ends (ADR-0208). `FlowSuggestService` freezes the suggest script of a flow input at the base ref or the **Start branch** for the script module. A flow run that enters an ask step, or a step that needs an approval, is suspended there with no session and no step script started, and announces it with `FlowStepSuspendedEvent` for the notification module; `FlowStepAnswerService` records the answer of an ask step, or the approval or the rejection of the other, which `AnswerStepCommand`, `ApproveStepCommand` and `RejectStepCommand` carry, and `StepSuspensionDomainService` says which steps suspend, the buttons of an ask step and the step outputs an answer records (ADR-0215). A choose step suspends the same way on the variants of a foreach step, which `StepChoiceDomainService` orders by the pick of a judge, unless the judge alone answers; a step with a notify script announces its ask with `FlowAskOpenedEvent` and its end with `FlowAskClosedEvent`, for the script module to run the script, and `FlowService.relayAnswer` takes the answer it relays, the first answer winning and its answerer kept with the step run (ADR-0217). A step that fails stops its flow run on a failed stop instead of failing it, which the repository announces once saved with `FlowStepFailedEvent`, as it announces the success or failure of a run that is not a **Child run** with `FlowRunEndedEvent`, both for the notification module; `FlowService.movedOnFrom` tells whether the step of a session already ended, and `FlowService.trailOf` the labels from the variant or the flow step that started a **Child run** down to one of its steps; `FlowRunControlService` skips the step a run waits on, goes on with the conversation of an interrupted one on `ContinueStepCommand` (ADR-0247), restarts a run from a step it played, on the code from before that step when a checkpoint of it was kept, through `FlowRunReturnService`, which also puts the worktree back on an earlier run on `WorkFromRunCommand` (ADR-0285), pauses and resumes it, and stops it, which `SkipStepCommand`, `RestartRunCommand`, `PauseRunCommand`, `ResumeRunCommand` and `StopRunCommand` carry, announcing a stop with `FlowRunStoppedEvent` for the notify scripts, the variant module and the **Child run** (ADR-0216); `FlowRunStopService` then turns off the sessions of the canceled steps and stops the step scripts and the lanes' launches through what the script module hands `FlowService.stopsScriptsWith`, and the lane worktrees go last (ADR-0241); it also turns off the sessions of the variants not kept, those of their **Child run** included, once a choose step kept one (ADR-0275). `FlowRunAgainService` starts a run again of a flow run that is over, from the flow as it reads today, through `RunFlowAgainCommand`, and `GetRunAgainQuery` tells what it would keep; `RunAgainDomainService` compares the two snapshots step by step and plans the kept steps and the kept results of another A/B (ADR-0223). `FlowStepTestService` plans the step test of one script step for the script module, through `FlowService.stepTestOf`: the step's frozen script, its secrets and time limit, and the flow inputs of the flow's last launch or of its declared example (ADR-0221). A variant that fails or is skipped is ruled out and the others go on, the step failing only when none succeeded (ADR-0247). A foreach step a choose step reads is a variant step: the flow run asks the variant module, with `FlowVariantsStartingEvent`, `FlowVariantEndedEvent` and `FlowVariantKeepRequestedEvent`, to snapshot its start, set each variant aside and apply the kept one, and goes on when `FlowService.variantsReady`, `variantSetAside` and `variantKept` answer; the variant phase is read from the step runs, never stored, and each step session and script gets `VERDIKT_RUN`, `VERDIKT_STEP`, `VERDIKT_VARIANT` and, in a variant, `VERDIKT_ARTIFACTS_DIR` (ADR-0224). Under `workspace: own`, a foreach step plays its **Lanes** at once, each in a lane worktree, and the run holds several live step runs until every lane ended; the flow asks the variant module, with `FlowLanesEndedEvent`, to set the lanes aside, with `FlowMergeRequestedEvent` to merge those of a merge step, with `FlowMergeCheckEvent` to check the files of a resolve session again at each end of its reply, and with `FlowLanesClosingEvent` to remove the lane worktrees a run that is over names; `FlowMergeStepService` gives the start of a **Resolve session**, and `LeaveLaneOutCommand` carries **Leave out** (ADR-0226). `StepAgentDomainService` gives the **Agent** a skill step runs with, the agent before names when a stored step names none, and tells what that agent can do, from the agent catalog the session module publishes (`AGENTS`); the load check, the expansion of a launch, the start check, the run view and run again all read it there (ADR-0227). `LaunchAgentDomainService` gives the steps that name none the agent a start brings, such as that of an automation, or else the **Default agent**, with a model that agent has, and says why it cannot play one of them (ADR-0331, ADR-0333). A workflow step is checked and frozen by `WorkflowStepDomainService`, which also writes its instruction and reads its result, and `FlowWorkflowStepService` gives its frozen script, once trusted, to the start of the step's session, keeps with the step run and its session the [Workflow run](../session/GLOSSARY.md) that `WorkflowRunStartedEvent` names, and ends the step from how that workflow run ended once the session's reply ends, `FlowSummaryWaitService` timing the wait for a summary that is late (ADR-0243); a Retry or a Restart of the step resumes that workflow run in the conversation of the step's earlier session (ADR-0229). The `labels:` of a flow say what its task is for: a text, one input or one step output each, checked by `FlowLabelDomainService`; the first two are in the `FlowLaunch`, for who starts the task to hand on, where `FlowTaskLabelDomainService` fills the inputs nobody gave from the labels of the task and refuses a flow whose own text differs from one of them, and a run publishes `FlowLabelsFoundEvent` once a step ended with the value of one, and at its start when it runs again, with those of its file the task lacks: the inputs that feed the others take the values of the task.

`FlowService.stepAddition` gives the [Session addition](../task/GLOSSARY.md) of a flow step, the text a step's session receives on top of the agent instruction, with each field and condition in braces, built by the same code as the step's system prompt and first message.

## Language

**Flow**:
A named, ordered list of steps a task plays one after another, each a skill or a script.
_Avoid_: pipeline, chain, recipe

**Flow token**:
The `/<name>` a prompt begins with to start a flow.
_Avoid_: flow command, slash name

**Flow title**:
The title a flow gives the task that starts on it, text and the flow inputs it reads, in its `title:`.
_Avoid_: task name, title template

**Flow defaults**:
The model, effort and permissions a flow sets for every step; a step's own model or effort wins over them, and they win over the choices of the New task bar, the permissions never past the **Permission cap** of the start. A model of another agent than the one that plays the step is left out (ADR-0333).
_Avoid_: flow settings, base settings

**Flow group**:
The flows of one folder: one repo's, or the user's own.
_Avoid_: flow section, flow category

**Step**:
One link of a flow: a skill it calls, with the **Agent** it names when not the default one (ADR-0333), and its own model and effort when they override the flow's, a script it runs, a workflow it runs, or a question it asks the user (ADR-0215).
_Avoid_: stage

**Step session**:
The choice of conversation a skill step's session starts from: a fresh one, `new`, the default; the one of the step played before it, or before its foreach step for an item run, `reuse`; or a copy of that one, `fork` (ADR-0210, ADR-0211).
_Avoid_: session mode, conversation mode

**Ask step**:
A step that asks the user a question, with its answer fields, and runs nothing (ADR-0215).
_Avoid_: question step, prompt step, input step

**Answer field**:
A value an ask step asks the user for beside its answer, free text or one of its options (ADR-0215).
_Avoid_: form field, question field

**Approval**:
The user's go for a skill or script step that asks for it, given after seeing what the step will send and before it runs (ADR-0215). A tool step asks through a [Tool question](../tool/GLOSSARY.md) instead (ADR-0308).
_Avoid_: confirmation, sign-off

**Choose step**:
A step that keeps one of the variants of a foreach step, picked by the user, suggested or picked by a judge, and gives its outputs to the run (ADR-0217).
_Avoid_: pick step, selection step, compare step

**Variant**:
One item run of the foreach step a choose step reads, named by its item's label, with the step outputs it recorded, those of its child run's last step for a flow step (ADR-0217, ADR-0228).
_Avoid_: candidate, alternative

**Variant step**:
A foreach step that a choose step reads, whose variants all start from the same start snapshot and are set aside after they end, so only the kept one reaches the steps after the choose (ADR-0224).
_Avoid_: same-start step, A/B step

**Variant phase**:
Where a variant step stands between its start and its Keep: starting, playing a variant, setting one aside, or keeping the winner (ADR-0224).
_Avoid_: variant state, variant status

**Budget**:
The most minutes, tokens or both that one variant of a variant step may spend before it is stopped; a limit, never a measure of what it spent (ADR-0224). The minutes leave out the time a [Tool question](../tool/GLOSSARY.md) of the variant, or of a sub-flow it plays, is open, and start over when Verdikt opens again.
_Avoid_: quota, allowance, cost cap

**Budget reached**:
The end of a variant that its budget stopped before it finished (ADR-0224, ADR-0244).
_Avoid_: timed out, over budget, budget exceeded

**Run key**:
The short name of a flow run among the runs of its task (ADR-0224).
_Avoid_: run slug, run name

**Keep mode**:
What a flow or a step adds to the documents of the task from the variants a choose step did not keep: their artifacts, or nothing (ADR-0224, ADR-0275).
_Avoid_: retention, cleanup mode

**State path**:
A path of the worktree that git ignores but that belongs to each variant of a variant step like its tracked files, such as a cache or a local database (ADR-0224).
_Avoid_: cache path, extra path

**Judge**:
The earlier step whose outputs rank the variants of a choose step, preselecting the first or picking it alone (ADR-0217).
_Avoid_: grader, evaluator, referee

**Notify script**:
A frozen script a step that asks names, run while the step waits, that sends the question elsewhere and may relay an answer (ADR-0217).
_Avoid_: notifier, webhook, relay script

**Answerer**:
Who answered a suspended step: the user, in the app or through a **Notifier tool** (kind `person`), a judge step (kind `step`), or a notify script with who and where it says (kind `script`) (ADR-0217, ADR-0336).
_Avoid_: responder, answered-by

**Script step**:
A step that runs a script of the folder its flow comes from instead of calling a skill, with no session of its own (ADR-0204).
_Avoid_: command step, shell step, script task

**Tool step**:
A step that runs a [Tool](../tool/GLOSSARY.md) of the repo or of the user, with no session of its own, and whose step outputs are those the tool's header declares, or all it prints when it declares none. It runs the file the worktree holds when it starts, not a frozen copy (ADR-0308).
_Avoid_: action step, plugin step

**Given values**:
What the `with:` of a tool step hands its tool: a value for each tool input by its name, or a list of arguments for a tool that declares none.
_Avoid_: tool args, payload

**Launch tools**:
The tools the start question may ask about: those of the project the flow, its sub-flows and its skill steps use, or every one of the branch for a task started by hand (ADR-0304). While the question about a **Tool trust** is open, those of the branch that differ from the base ref too (ADR-0306).
_Avoid_: branch tools, required tools, new tools

**Tool trust**:
What a flow whose file says `trust-tools: true` gives its new and changed project tools: they run without the question about trust. It counts by itself when the file at the base ref has the line, else after a yes to that version of the file, and covers the versions seen at launch and those the run writes, until that yes is revoked (ADR-0306).
_Avoid_: auto-approve, skip permissions, trusted flow

**Named tools**:
The tools and folders of tools a skill step lists in its `tools:`, which its agent is told to use and the start question covers.
_Avoid_: allowed tools, tool list, toolset

**Flow step**:
A step of a flow that stands for a whole other flow, its sub-flow, and whose step outputs are those of its child run's last step (ADR-0228).
_Avoid_: call step, nested step

**Sub-flow**:
The flow a flow step runs, frozen in its parent's flow snapshot when the parent starts; it cannot run a flow itself (ADR-0228).
_Avoid_: nested flow, called flow

**Child run**:
A flow run of a sub-flow that belongs to one pass or item of a flow step rather than to the task, which never lists it among its runs. Once it is over, only its parent plays its sub-flow again, in a new child run (ADR-0228).
_Avoid_: nested run

**Workflow**:
A team of Claude Code agents, set to work phase after phase on one piece of work, that a flow hands to Claude in one of its steps; what Claude Code calls a workflow.
_Avoid_: agent flow, agent team

**Workflow step**:
A step of a flow that has Claude run one workflow in a session of its own, whose result is the step output it hands to the steps after it (ADR-0229).
_Avoid_: agent step, orchestration step

**Workflow phase**:
One of the named parts a workflow step's workflow goes through in turn, with the agents that work in it, shown under its step.
_Avoid_: workflow stage, agent group

**Step output**:
A named value a step, script, skill or ask step, hands to the steps after it in its flow run (ADR-0206, ADR-0207, ADR-0215).
_Avoid_: step result, return value, artifact

**Output declaration**:
What a step says it records as step outputs, in its `outputs:`: each one's type, whether it is required, secret or shown on the task (`show:`), and its refresh script; a step that declares some refuses any other key (ADR-0207, ADR-0214).
_Avoid_: output schema, output spec

**Flow input**:
A named, typed value a flow takes when it starts, given after the flow token or by name in the New task form, or else its default (ADR-0207, ADR-0212). A run tells the ones it started with, a secret one masked.
_Avoid_: argument, field, parameter

**Skill pick**:
The skill chosen at launch for a flow input of type `skill`, with its skill level unless it was given by name alone, which the steps that read the input run (ADR-0276).
_Avoid_: selected skill, skill choice, dynamic skill

**Reference**:
A pointer in step args, or in place of the skill a step names, to a flow input (`${{ inputs.<name> }}`), to an earlier step's step output (`${{ steps.<id>.outputs.<key> }}`), to the answer of an earlier ask step (`${{ steps.<id>.answer.<field> }}`, `outcome` for the answer itself), to the round of the step (`${{ loop.round }}`) or to the item a foreach step plays (`${{ item }}`, `${{ item.<field> }}`), replaced by its value when the step starts, or at launch where it stands for a skill (ADR-0276); one that points at nothing is a flow problem (ADR-0207, ADR-0208, ADR-0211, ADR-0215).
_Avoid_: variable, template, placeholder

**Held step**:
A step run whose session or script ended without a required step output, so its flow run waits on it with its step not done (ADR-0207).
_Avoid_: blocked step, stuck step, failed step

**Rerun the step**:
A new attempt of the step run its flow run waits on (held, failed, stopped by an answer its next: table does not list or by its loop limit, or interrupted), at the same round: a new session for a skill step, its script, with the same `VERDIKT_STEP_RUN_ID`, for a script step (ADR-0207, ADR-0247), its question asked once more, the run **Suspended**, for an ask step (ADR-0215), called Retry in the banner of a failed or interrupted step. Refused on a step that ended well when its run only waits because it is **Paused**: the run goes on with Resume, and **Restart from a step** plays that step again.
_Avoid_: restart, replay

**Attempt**:
One play of a step run, from its start to its end, by a session or a script run (ADR-0247).
_Avoid_: try, play number

**Continue the step**:
Going on with an interrupted agent step in the same session and the same conversation, where it was cut (ADR-0247).
_Avoid_: resume the step, wake the step

**Ruled out**:
Said of a variant that failed or that the user skipped, which cannot be chosen (ADR-0247). The choice card reads "failed, set aside" or "skipped, set aside".
_Avoid_: discarded variant, dropped variant

**Failed stop**:
The route stop of a flow run whose current step failed: the run waits, not failed, until the user reruns or skips the step (ADR-0216).
_Avoid_: failed run, crash

**Step failure**:
Why a step run failed, in words the user reads (ADR-0240).
_Avoid_: error message, failure reason

**Run version**:
The number of times a flow run was saved (ADR-0240).
_Avoid_: save count, lock number

**Needs stop**:
The route stop of a flow run whose next step reads a step output of a step that was skipped, so it does not start (ADR-0216).
_Avoid_: missing dependency, dependency stop

**Skip the step**:
Ending the step a flow run waits on as skipped, with no step outputs, and going on where its next: leads, the user picking where when that depends on its answer; without a next:, to the step below it in the flow's file, the run ending after the last (ADR-0216, ADR-0247). Refused on a merge step with an **Unresolved conflict** (ADR-0226).
_Avoid_: ignore, bypass, continue on error

**Restart from a step**:
Playing again a step the flow run already played, and every step after it, in a new round of each, from the flow snapshot of the run and the files as they were before that step, or as they are when no checkpoint of it was kept; the step runs played before stay as old rounds, and a skill step may get other step args. Refused while a step runs, and on a **Child run** that is over (ADR-0216, ADR-0228, ADR-0285).
_Avoid_: rerun the run, reset, start over

**Work from a run**:
To put the worktree of a task back on the code and the documents of an earlier flow run, or of a [Run before a restart](../checkpoint/GLOSSARY.md), without playing anything (ADR-0285).
_Avoid_: check out a run, restore a run, switch run

**Paused**:
Said of a flow run the user asked to hold: its current step ends as it would, and no next step starts until it is resumed, nor the next variant after one the user skips (ADR-0216, ADR-0247). A child run that ends while paused hands its pause to its parent, which holds before its own next step.
_Avoid_: halted, frozen run

**Stop the flow**:
The end of a flow run as canceled, with all it still runs and its child or parent run, at the user\'s request as opposed to a run **Put away** (ADR-0216, ADR-0241).
_Avoid_: kill, abort

**Run again**:
A new flow run, in the same task, of a flow run that is over and is not a child run, frozen from the flow and skills as they read today and the scripts of the task's worktree, made of kept steps and the steps after them, on a branch of its own unless it only adds steps (ADR-0223, ADR-0228, ADR-0234, ADR-0251, ADR-0282). Its flow is the **Worktree version**, or, for another A/B, the version the user picks (ADR-0279).
_Avoid_: run it twice, clone the run

**Worktree version**:
The flow of a flow run and the skills, scripts and MCP servers it uses, as the worktree of its task holds them, committed or not, completed by the version launched for what the task did not change and by the user's home for what is personal (ADR-0279).
_Avoid_: task copy, current version

**Another A/B**:
A run again that starts from a step up to a foreach step over a flow input, with the checked variants to run and the kept results of the others.
_Avoid_: rerun the variants

**Kept step**:
A step run of a run again taken over from the earlier run with its status, step outputs and answer, played by no session.
_Avoid_: cached step

**Kept result**:
The step outputs of a variant that already ran in the earlier run and is left unchecked in another A/B, handed on to the new run.
_Avoid_: cached result, old result

**Run number**:
The place of a flow run among the runs of the same flow in its task, counted from 1 in the order they started.
_Avoid_: run index, run count

**Enter the value**:
A required step output a held step lacks, recorded by hand by the user; the step ends once none is missing (ADR-0207).
_Avoid_: override, fill in, patch

**Suggest script**:
The script of a flow input that offers values for it, named by its `suggest:` and trusted at the start question of its flow (ADR-0207, ADR-0250).
_Avoid_: autocomplete, lookup, provider

**Refresh script**:
The script a declared step output names by its `refresh:` to tell what its value stands for now, frozen with its flow run and trusted like a step's script; never for a secret output (ADR-0214).
_Avoid_: status script, poller, watcher

**Frozen script**:
The script of a script step, or the refresh script of a declared step output, as it was when its flow run began, in the task's worktree when the task was there before the run, the only version that may run for it (ADR-0204, ADR-0214, ADR-0234).
_Avoid_: script snapshot, pinned script, cached script

**Requires**:
The commands a flow needs on the user's machine before it may start (ADR-0205); the agents its steps run are asked apart, as [Missing agents](../agent-provider/GLOSSARY.md) (ADR-0335).
_Avoid_: dependencies, prerequisites, needs

**Start question**:
The single question a start asks before anything is created, about `launch.sh` when the start makes a worktree, a task without a flow included (ADR-0272), the scripts and the server approvals the user does not trust yet, the suggest scripts of the flow included (ADR-0250), the commands it requires, the agents of its steps that are not installed, the step secrets that are missing and the remote MCP servers not signed in yet; a step whose MCP servers run something not trusted by then asks it again for itself, and a step test asks it for its one script and its secrets (ADR-0205, ADR-0222, ADR-0235, ADR-0250).
_Avoid_: trust prompt, launch check, preflight

**Step args**:
The text a step calls its skill with instead of the text the flow was launched with; each `$ARGUMENTS` in it stands for that text, and each reference for its value.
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
The fixed line an agent ends its reply with to say its step is done.
_Avoid_: done tag, completion signal, sentinel

**Flow run**:
One launch of a flow in a task, played from its flow snapshot and recorded with each of its step runs (ADR-0202, ADR-0247).
_Avoid_: execution, flow instance, flow state

**Run status**:
Where a flow run, or one of its step runs, stands in its life: at work, waiting for the user, suspended, over, failed, or cut off (ADR-0202, ADR-0204, ADR-0215).
_Avoid_: run state, run phase, progress

**Suspended**:
The run status of a flow run, and of its step run, stopped on an ask step, on a step awaiting its approval (ADR-0215), or on a choose step waiting for a person to keep a variant (ADR-0217). A tool step reads so while its [Tool question](../tool/GLOSSARY.md) is open, without being stored so (ADR-0308).
_Avoid_: blocked, on hold

**Interrupted**:
The run status of a flow run whose current step was cut off when its claude or its script went away with the app, found at start-up, or when its task was turned off or archived (ADR-0247, ADR-0271, ADR-0284); such a run is not over, and waits until the user continues, reruns or skips the step, while a step that never began in a run that kept a variant starts at the next launch instead (ADR-0271, ADR-0304). The page words it "was stopped".
_Avoid_: crashed, stale, orphaned

**Put away**:
An unfinished flow run whose task is archived, kept waiting on what it waited on, with a step that worked **Interrupted** (ADR-0284).
_Avoid_: archived run, parked run

**Hand-over**:
The passage of a flow run from one step run to the next.
_Avoid_: handoff, transfer, next link

**Step run**:
One step of a flow run as it is played, by a session of the task for a skill step or by its script alone for a script step.
_Avoid_: step execution, run step, chain link

**Step runs**:
Every step run of one flow run, item runs included, in the order they were played; the step runs of a step are those of that step alone, in the same order.
_Avoid_: step history, step list

**Foreach step**:
A step played once for each item of the list its `foreach:` reads when it starts (ADR-0211).
_Avoid_: loop step, map step, fan-out, matrix

**Item run**:
The step run that plays one item of a foreach step, under the step run of that step (ADR-0211).
_Avoid_: sub-run, child step

**Lane**:
An item run of a `workspace: own` step, which plays at the same time as the others, each in a lane worktree of its own (ADR-0226).
_Avoid_: parallel run, track, sub-task

**Workspace**:
Where the items of a foreach step play, `shared` in the task's worktree one after another, or `own` each in a lane worktree of its own at once (ADR-0226).
_Avoid_: sandbox mode, isolation

**Join**:
The later step that brings the lanes of an `own` step back into the task's worktree: a `choose:` step whose kept lane is merged with `merge: winner`, or a merge step that keeps them all (ADR-0226).
_Avoid_: fan-in, gather

**Merge step**:
A `merge: all` step, the join that brings every lane of the `own` step before it into the task's worktree, each lane being one part of the work rather than a candidate (ADR-0226).
_Avoid_: join step, combine step

**Merge report**:
What a merge step did with each of its lanes, merged, in conflict or left out, which version was chosen of each **Unmarked conflict**, and why it stopped where it did (ADR-0226, ADR-0280).
_Avoid_: merge result, merge log

**Resolve session**:
The session in which an agent of a merge step resolves the conflicts git marked in the files of one lane, or reviews the whole merge under `resolve: always`; when the agent fails, a person finishes in it (ADR-0226, ADR-0331).
_Avoid_: conflict agent, fixer session

**Unresolved conflict**:
The conflict of a lane a merge step wrote in the task's files, markers included, until a check finds none left and every **Unmarked conflict** is chosen, or the lane is left out; the step cannot be skipped meanwhile (ADR-0226, ADR-0280).
_Avoid_: open conflict, pending conflict, dirty merge

**Unmarked conflict**:
One or more files of an **Unresolved conflict** that markers alone cannot settle, such as one deleted on a side and changed on the other, a binary one or ones renamed apart (ADR-0280).
_Avoid_: silent conflict, tree conflict, binary conflict

**Version choice**:
A person's pick of the version a merge step keeps of an **Unmarked conflict**: the one already merged, the lane's, or the file as it is in the task (ADR-0280). Never made by an agent, and kept in the **Merge report**.
_Avoid_: conflict answer, side pick

**Left conflict**:
The conflict a flow run that is over left in the task's files, said on the task until none of them holds a marker or is an **Unmarked conflict** nobody chose a version of (ADR-0226, ADR-0280).
_Avoid_: remaining conflict, leftover markers

**Leave out**:
To go on with a merge step without a lane in conflict, the task's files put back as they were before that lane, whenever the run waits on that lane; a lane that failed or was skipped is left out from the start (ADR-0226).
_Avoid_: drop the lane, discard the lane, abandon

**Item override**:
A skill, model, effort, args or budget that one item of a foreach step sets for itself in place of its step's.
_Avoid_: item config, per-item settings

**Step id**:
The name that sets a step apart from the other steps of its flow, written with `id:` or given from its skill or its script's file, and fixed in the flow snapshot.
_Avoid_: step key, step name, step slug

**Round**:
How many times the step of a step run was played before it within its flow run, 0 the first time; a loop plays a step again in a new round (ADR-0208).
_Avoid_: iteration, retry

**Flow version**:
The `version:` a flow file opens with, 1 when it has none; only a version 2 flow may say where its run goes after a step (ADR-0208).
_Avoid_: schema version, format version

**Next**:
The step a flow run plays once a step ends: the step below, or the one the step names for its answer (ADR-0208).
_Avoid_: goto, branch

**Next taken**:
The next a step's run went to in a flow run; the end is a next taken once the run succeeds. The nexts taken of a run are the path it took.
_Avoid_: taken edge, followed branch, path

**Answer**:
The word a step ends with, the button the user picks on an ask step, or the variant kept on a choose step, that picks its next step (ADR-0208, ADR-0215, ADR-0217).
_Avoid_: verdict, decision, result

**Skipped**:
Said of a step its flow run passed over (ADR-0208), or one the user skipped, whose step run ends canceled with the date it was skipped (ADR-0240).
_Avoid_: bypassed, omitted, not taken

**Loop limit**:
How many times in a row a flow run may go back to an earlier step before it stops (ADR-0208).
_Avoid_: retry limit, max retries

**Route stop**:
Why a flow run waits: its step's answer is missing from its next: table, its loop limit is reached (ADR-0208), its step failed, its next step needs the outputs of a skipped one, or it is paused after a step that ended. Each says what ends it: a step that ended well is rerun on a missing answer or a loop limit, never on a pause.
_Avoid_: blocked run, stuck run

**One more round**:
Going back once more, at the user's request, from a flow run whose loop limit stopped it (ADR-0208).
_Avoid_: extend the loop, extra round

**Flow snapshot**:
The flow as it was when its run began, with each step's step id, its args as written, its model and effort resolved, its frozen script, its brought scripts, the skill versions its skill steps run, the frozen refresh scripts of its outputs and the frozen declarations of the MCP servers a skill step names with the digest of their code, and the choices its start made. A later edit of the file, a script or a skill changes no run.
_Avoid_: flow copy, frozen flow

**Organisation flow**:
A flow named `<namespace>:<name>` that a past run played from an organisation's plugin repository (ADR-0273).
_Avoid_: team flow, shared flow, plugin flow

**Project flow**:
A flow that belongs to one repo and is shared with it, read at the repo's base ref, or at its start branch in New task (ADR-0268), changed in that repo like its code, and calls the project skills of that repo, and a personal skill only as a **Skill pick**.
_Avoid_: repo flow, local flow

**Personal flow**:
A flow that belongs to the user, changed in its own file, offered in every repo, which wins over a project flow of the same name. It may call the personal skills and the project skills of the repo it runs in.
_Avoid_: user flow, global flow

**Local draft**:
A project flow found only in the repo's working tree, missing from the base ref, or from the start branch of a new task (ADR-0268), which the Flows page marks New, unless the base ref had it where the checkout left it (ADR-0190, ADR-0218, ADR-0254).
_Avoid_: draft flow, unmerged flow

**Outdated draft**:
A local draft the base ref had where the checkout left it, and has dropped since (ADR-0254).
_Avoid_: stale draft, dropped flow

**Local copy**:
The files of a project flow in the repo's working tree, its own, those of its scripts and its tools, and those of the skills it names or may run, that differ from the same flow at the base ref, or at the start branch of a new task (ADR-0268), one of them at least changed there and not only at the base ref (ADR-0218, ADR-0252).
_Avoid_: local version

**Deleted locally**:
A project flow of the base ref whose file is gone from the repo's working tree, though the checked-out commit, or the one its branch left the base ref at, has it.
_Avoid_: removed flow, missing flow

**Brought script**:
A project script a launch writes into the task's worktree, which lacks it or holds an older version the task did not change (ADR-0251). The files of a project tool are brought the same way, with their text, for a flow started from its local copy (ADR-0308).
_Avoid_: copied script, injected script

**New flow**:
A flow asked for in Verdikt, written by an agent in a flow conversation or opened empty in the editor, recorded from its creation until its first launch or its deletion, so its name is taken before its file exists (ADR-0219, ADR-0259).
_Avoid_: draft, created flow, fresh flow

**Flow conversation**:
A conversation with an agent that writes or changes one flow, with its request, its session and the flow file as it stood just before. A flow has as many as were opened, none replaces another, and each can be archived and restored (ADR-0259); a [Tool conversation](../tool/GLOSSARY.md) is kept in the same table, under a kind of its own.
_Avoid_: edit session, revision, change request

**Flow check**:
The verdict Verdikt gives the agent on the file of a flow conversation: passed, or its first flow problem with its line (ADR-0259).
_Avoid_: flow validation, flow lint

**Step change**:
How one step of a flow differs between two versions of its file, in what it does or in where it leads (ADR-0220).
_Avoid_: step diff, step delta, modification

**Graph of changes**:
The graph of a flow with each step and link marked by its step change since the request of a flow conversation or since the base ref (ADR-0220, ADR-0259).
_Avoid_: diff graph, change map

**Launch text**:
The text a flow is launched with, typed after its token or in the New task form.
_Avoid_: starting text, prompt of the flow

**Value from outside**:
A flow input or a launch text whose value the start says came from an event rather than a person, and so an item of such a list or what a sub-flow receives of it. A prompt gives it only as data to read, in the block of the step outputs, while a script and a tool get the value itself.
_Avoid_: untrusted input, tainted value, external input

**Permission cap**:
The widest permission mode the steps of a run may have, given by its start and kept with its snapshot: a flow that asks for a wider one runs with the cap. The agent's own settings count as wider than any cap but full access.
_Avoid_: permission limit, maximum permissions

**Launch ask**:
What a flow asks for before it starts: its flow inputs, a launch text when it declares none and a step takes one, or nothing.
_Avoid_: launch form, launch prompt

**Launch note**:
The account of the launch of a flow, kept as the **Initial prompt** of the task it makes, every secret input masked (ADR-0277).
_Avoid_: launch summary, flow header

**Checkout flow**:
A flow whose launch from New task makes a checkout task rather than a task with a worktree of its own, as its `task: false` asks (ADR-0249).
_Avoid_: worktree-less flow, in-place flow

**Launch from**:
The version of a project flow with a local copy that a launch runs: the one of the start branch or its local copy (ADR-0218, ADR-0268).
_Avoid_: launch source, run origin

**Flow source**:
Where a project flow was read: a branch, the base ref or the start branch, and its commit, the working tree, or the worktree of a task that runs it again (ADR-0190, ADR-0202, ADR-0218, ADR-0268, ADR-0279).
_Avoid_: origin, flow location

**Launchable**:
Said of a flow whose file the format accepts and whose every step is a skill the repo offers or a script its folder holds, and whose every MCP server a skill step names is declared where the flow can see it, every agent a skill step names having the capabilities its step asks of it, so its token starts it; a flow that is not stays listed with its flow problem.
_Avoid_: runnable, valid, enabled

**Not ready in**:
The connected repos a launchable personal flow cannot start in, each with its flow problem there, such as an MCP server or a skill that repo lacks. A personal flow no repo can start is not launchable at all (ADR-0273).
_Avoid_: partly launchable, unavailable in

**Flow problem**:
Why a flow is not launchable and, when the fault lies in its file, where in the file it lies, or both files when a folder holds its `.yaml` and its `.yml` file (ADR-0165, ADR-0173).
_Avoid_: error, flow error, validation error
