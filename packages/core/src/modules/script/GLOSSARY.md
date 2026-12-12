# Script

The scripts a repo gives Verdikt to prepare and to clean up a task's worktree. `ScriptService` reads a script in the worktree, has the trust module ask the user before it runs, starts it with the task's port range through the process module, follows its log and keeps how it ended. It reacts to `WorktreeReadyEvent` by running `launch` once, gives a task's shell place once `launch` passed, and stops every process of a task in one call. A task that is off runs no `launch` and no shell, whoever asks, and a `teardown` asked for by the page does not start for a task that is on. `ScriptTurnService` reacts to `TaskStateChangedEvent` and applies a task's turns one at a time, in the order they were made: when a task turns off, it stops every process of the task, then runs `teardown`, which is reaped as soon as it exits so nothing it starts stays on; when a task turns on, it waits for a `teardown` under way to end, then runs `launch` again, unless a later turn of the task comes first, since a `teardown` has no time limit of its own outside the **Teardown bound**. The run a turn starts is held from the event on, and nothing stops or waits for it until the turn resumes it. `ScriptService.teardownEnded` waits for a task's `teardown` under way, or held by a turn, to end, and stops it past the **Teardown bound**, for an archive and the restore of a missing worktree (ADR-0090). `StartupTurnOffService` turns off, when the host starts with the app and not when it restarts under it, every task this device left on, its own and its picked-up ones, before the page reads them; each `teardown` runs behind the start, and one that fails or passes its bound is logged (ADR-0193). `ScriptService.launchEnded` waits for the end of a task's `launch` that a restore waits for: `passed`, `absent` when the repo has no `launch`, or `off` when the task turned off first; only a `launch` run live or started once the wait began counts, so a run that ended before it is never taken for the new one; a `launch` that waits for the user, was declined or failed is waited through until the user runs it again, and the wait ends as soon as the restore is stopped (ADR-0091). `ScriptRunningService` reads what a task runs, which its flag does not say: `running` while a process its worktree owns is live, `ready` when nothing runs and its `launch` passed or was absent since the app opened, `stopped` otherwise, and pushes the changes of that reading when the process module's records change or a script run ends; a turn on asked for a task already on (`TaskRelaunchAskedEvent`) runs `launch` only when it reads `stopped` (ADR-0114). `ScriptViewService` shows where a script run stands, for the page. `ScriptTrustService` lists the repos where the user trusts at least one script, with those scripts, and revokes a repo, for Settings › Scripts. Each script run is one row of a table only the host has (ADR-0025).

## Language

**Script**:
A shell script a repo gives Verdikt to run in a task's worktree.
_Avoid_: hook, setup file, command

**Launch**:
The script that prepares a task's worktree, when it is first ready and each time the task turns on, installing what the task needs before its agent starts.
_Avoid_: setup, init, bootstrap

**Launch end**:
How a task's launch ended: passed, absent when the repo has no launch, or off when the task turned off first.
_Avoid_: launch result, launch outcome

**Teardown**:
The script that stops what a task's launch started, before its worktree is turned off or archived.
_Avoid_: cleanup, shutdown, destroy

**Teardown bound**:
How long Verdikt waits for a `teardown` to end before it stops it, in an archive, the restore of a missing worktree or the turn off of a task left on at start (ADR-0090, ADR-0193).
_Avoid_: teardown timeout, grace period

**Script run**:
Where one script of one task stands: waiting for the user's trust, declined, running, passed, failed, or absent from the worktree.
_Avoid_: job, execution, attempt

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
_Avoid_: error, crash

**Interrupted**:
The script failure of a run the host was still running when it stopped, found running when the host starts again.
_Avoid_: aborted, lost, orphaned

**PATH seen**:
The `PATH` a script ran with, kept when it ended on a command it could not find, so the user can see where it looked.
_Avoid_: search path, environment dump

**Stop**:
To end at once every process a task's worktree owns, the script under way included, which fails as stopped.
_Avoid_: kill, abort, cancel

**Held run**:
A live run a turn has claimed but not started yet.
_Avoid_: reserved run, queued run, pending run

**Shell place**:
Where a task's terminals run: the task's worktree and its ports.
_Avoid_: shell context, terminal options
