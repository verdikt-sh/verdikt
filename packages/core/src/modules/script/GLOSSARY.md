# Script

The scripts a repo gives Verdikt to prepare and to clean up a task's worktree. New task labels `launch.sh` "Setup script", a label for the user alone: the code and the docs say launch. `ScriptService` reads a script in the worktree, has the trust module ask the user before it runs, starts it with the task's port range through the process module, follows its log and keeps how it ended. It reacts to `WorktreeReadyEvent` by running `launch` once, and to `CheckoutReadyEvent` by keeping a checkout task's `launch` absent without reading the repo's checkout, so its agent and shell start there (ADR-0218); gives a task's shell place once `launch` passed, and stops every process of a task in one call. A task that is off runs no `launch` and no shell, whoever asks, and a `teardown` asked for by the page does not start for a task that is on. `ScriptTurnService` reacts to `TaskStateChangedEvent` and applies a task's turns one at a time, in the order they were made: when a task turns off, it stops every process of the task and of its lane worktrees, whose `launch` runs again before a lane next plays, except in a lane whose own `teardown` is under way, which ends within its bound, then runs `teardown`, which is reaped as soon as it exits so nothing it starts stays on; when a task turns on, it waits for a `teardown` under way to end, then runs `launch` again, unless a later turn of the task comes first, since a `teardown` has no time limit of its own outside the **Teardown bound**. The run a turn starts is held from the event on, and nothing stops or waits for it until the turn resumes it. `ScriptService.teardownEnded` waits for a task's `teardown` under way, or held by a turn, to end, and stops it past the **Teardown bound**, for an archive and the restore of a missing worktree (ADR-0090). `StartupTurnOffService` turns off, when the host starts with the app and not when it restarts under it, every task this device left on, its own and its picked-up ones, before the page reads them, except the task of a flow run a kept variant leads on, whose `launch` it asks for again before the flow module goes on (ADR-0271), a hundred in one write, then finishes them ten at a time; each `teardown` runs behind the start, and one that fails or passes its bound is logged (ADR-0193, ADR-0270). `ScriptService.launchEnded` waits for the end of a task's `launch` that a restore waits for: `passed`, `absent` when the repo has no `launch`, or `off` when the task turned off first; only a `launch` run live or started once the wait began counts, so a run that ended before it is never taken for the new one; a `launch` that waits for the user, was declined or failed is waited through until the user runs it again, and the wait ends as soon as the restore is stopped (ADR-0091). `ScriptRunningService` reads what a task runs, which its flag does not say: `running` while a process its worktree owns is live, `ready` when nothing runs and its `launch` passed or was absent since the app opened, `stopped` otherwise, and pushes the changes of that reading when the process module's records change or a script run ends; a turn on asked for a task already on (`TaskRelaunchAskedEvent`) runs `launch` only when it reads `stopped` (ADR-0114). `ScriptViewService` shows where a script run stands and since when it runs, for the page, which says so once a `launch` runs for more than ten minutes: nothing cuts it, and `StopScriptCommand` stops it when the user asks. `LiveScriptService` tells the page each **Live script**, and `ScriptProgressService` keeps the log of a script under way every second, and marks it interrupted when the host quits (ADR-0247). `ScriptTrustService` lists the repos where the user trusts a script or an MCP server, with their `launch.sh` and `teardown.sh`, their flow scripts and their MCP servers (ADR-0272), and, apart from them, the MCP servers only the user declares (ADR-0273), and revokes a repo or those, for Settings › Scripts. `StepScriptService` runs the frozen script of a flow's script step when `FlowScriptStepStartedEvent` announces it, once its task's `launch` ended, or, in a task that already has its worktree, once no `launch` runs there, waits for trust or was declined (ADR-0272), with the step's flow inputs, earlier step outputs and, for an item run, its item on its standard input, a **Command channel** of the session module open for its step outputs and a time limit, checks again that the script is the one frozen and still trusted, hands how it ended back through `FlowService.scriptStepEnded`, stops it when its task turns off, starts none and keeps no row of one that never ran while the host quits (ADR-0271), and marks interrupted at start-up a step script run a crashed host left running (ADR-0204, ADR-0206); it ends as `worktree-failed`, without running, a step whose task's worktree failed, as `WorktreeService.settled` tells, rather than wait for a `launch` that never comes. A script that exits 127 ran a command it could not find: `CommandNotFoundDomainService` gives the **PATH seen**, which `ScriptRunnerService` keeps on a `launch` or `teardown` run and `StepScriptService` on a step script run, and the [Missing command](../shell-environment/GLOSSARY.md) of a step script run, as the last line of its standard error that names one says; neither is written into the log, and the page words them. `SuggestRunService` runs the **Suggest script** of a flow input `FlowService.suggester` gives, in the main checkout and only when it is trusted and the same there as at the base ref, with what the user typed on its standard input, a time limit and a size limit, one at a time per input, a newer call stopping the one before; `SuggestionListDomainService` keeps 50 **Suggestions** of its answer at most (ADR-0207). `OutputRefreshService` runs the [Refresh script](../flow/GLOSSARY.md) of a step output `FlowService.refresher` gives, in the task's worktree and only while it is the frozen script and trusted, with the output's value on its standard input, a time limit and a size limit, one play at a time per output shared by every caller; `OutputStateDomainService` reads the **Output state** it prints, and the last one read is kept in memory, given back with why a later play failed. `NotifyScriptService` runs the [Notify script](../flow/GLOSSARY.md) of an ask `FlowAskOpenedEvent` opens, in the task's worktree and only while it is the frozen script and trusted, with the ask on its standard input, its secrets and a command channel its `flow answer` reaches; it relays the answer to `FlowService.relayAnswer`, tells the flow module of a notify that failed, and stops the scripts that did not answer, SIGTERM then SIGKILL after 10 seconds, once the ask closes or its run stops (ADR-0217). `StepTestService` runs one script step of a flow alone, as `FlowService.stepTestOf` plans it, once trusted and still the script read: in a throwaway detached worktree for a project flow, or a scratch folder for a personal flow, with the step's secrets, a command channel for its step outputs and its time limit; it keeps the last **Step test** of each step in memory only, and a new one reaps the one before (ADR-0221). `LaneScriptService` runs `launch` once in a lane worktree, with the port range of its lane, before the lane plays and never while its task is off, and `teardown` there before the lane worktree is removed, bounded at five minutes; either runs only when the repo's script is already trusted, never asking the user, and `LanePlaceService` gives a lane's place and ports, given back once its lane worktree is removed (ADR-0226). A script of a flow, for a step, a step test, a notify, a suggestion or a refresh, runs from a private copy of its frozen bytes that `FrozenScriptGateService.fromCopy` writes, readable only by the user, and removes once it ends, never from the file it checked. `ToolStepService` plays the tool of a flow's tool step when `FlowToolStepStartedEvent` announces it, in the same place and after the same waits as a step script, but through a [Tool call](../tool/GLOSSARY.md), which asks what it must, runs the file the worktree holds and keeps its own log; it stops the call with its step, and tells nothing while the host quits, so the step reads as interrupted at start-up, unless its run kept a variant and its tool never began, when it starts again (ADR-0304). Each script run, and each step script run, is one row of a table only the host has (ADR-0025).

## Language

**Script**:
A shell script a repo gives Verdikt to run in a task's worktree.
_Avoid_: hook, setup file, command

**Launch**:
The script that prepares a worktree, installing what the work needs before its agent starts: a task's when it is first ready and each time the task turns on, a lane worktree's once, before its lane plays.
_Avoid_: setup, init, bootstrap

**Launch end**:
How a task's launch ended: passed, absent when the repo has no launch, or off when the task turned off first.
_Avoid_: launch result, launch outcome

**Teardown**:
The script that stops what a launch started: in a task's worktree before it is turned off or archived, in a lane worktree before it is removed.
_Avoid_: cleanup, shutdown, destroy

**Teardown bound**:
How long Verdikt waits for a `teardown` to end before it stops it, in an archive, the restore of a missing worktree or the turn off of a task left on at start (ADR-0090, ADR-0193).
_Avoid_: teardown timeout, grace period

**Script run**:
Where one script of one task stands: waiting for the user's trust, declined, running, passed, failed, or absent from the worktree.
_Avoid_: job, execution

**Step script run**:
The play of a script step's script by one [Attempt](../flow/GLOSSARY.md) of its step run, with its log and how it ended (ADR-0204, ADR-0247).
_Avoid_: step job, step execution

**Interpreter**:
The program a script runs under: the one its shebang names, else `/bin/sh`.
_Avoid_: runner, shell binary

**Live run**:
A script run of this host that has started and not ended yet, whose log still grows.
_Avoid_: flight, in-flight run

**Log**:
What a script wrote while it ran, line by line, its last lines kept when it writes too much.
_Avoid_: output, transcript, console

**Script failure**:
Why a script run failed, as one of a closed set of reasons: its exit code, a signal, a start that failed, a run Verdikt could not prepare, a file that could not be read, a host that stopped, or a stop asked for.
_Avoid_: crash

**Script error**:
A script failure other than a non-zero exit code; a flow step whose script ends in one gives no answer (ADR-0208).
_Avoid_: abnormal exit, broken run

**Interrupted**:
The script failure of a run the host was still running when it stopped, marked as the host quits or found when it starts again, with the log written so far.
_Avoid_: aborted, lost, orphaned

**PATH seen**:
The `PATH` a script ran with, shown to the user when a command it needed was not found.
_Avoid_: search path, environment dump

**Stop**:
To end at once a script under way, or every process a task's worktree owns, the script under way included; the script fails as stopped.
_Avoid_: kill, abort, cancel

**Live script**:
A `launch` or a step's script under way, which quitting Verdikt would cut.
_Avoid_: running job, background script

**Held run**:
A live run a turn has claimed but not started yet.
_Avoid_: reserved run, queued run, pending run

**Shell place**:
Where a task's terminals run: the task's worktree and its ports.
_Avoid_: shell context, terminal options

**Suggestion**:
A value a suggest script offers for a flow input, with the label it shows and an https address when it has one (ADR-0207).
_Avoid_: completion, hint, proposal

**Output state**:
What a refresh script last said a step output stands for now, shown next to its value: a label, an optional state with its tone, optional counts of checks passed, running and failed, and up to 20 rows (ADR-0214).
_Avoid_: output status, live value, badge

**Step test**:
One play of a flow's script step alone, outside any flow run and any task, with the inputs the user checked, whose log, step outputs and end are kept in memory until the next one (ADR-0221).
_Avoid_: dry run, step trial, test run
