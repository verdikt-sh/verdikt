# Process

Capability: starts a process that is never left orphaned.

`ProcessService` starts, tracks and reaps every process the host runs, keeps them on record in the process registry, and hands their trees to a watchdog that outlives the host (ADR-0006, ADR-0147). A parent, in `libs/process`, is the system's parent of a process, never its **Owner**: `orphanParents` names the processes that take in an orphan. The watchdog runs from `watchdog/watchdog.runner.ts`, in a process of its own without Nest.

## Language

**Owner**:
What a process is started for, such as a terminal, a task's worktree or one play of a flow's script step, and what can ask for all of its processes to be reaped.
_Avoid_: parent, holder

**Process tree**:
A process the host started, with every descendant it found in the same group or under it.
_Avoid_: family, subtree

**Reap**:
To stop a process tree in steps, from the gentlest signal to force, and keep it on record until it is confirmed gone.
_Avoid_: terminate, clean up

**Intent**:
What the registry keeps of a process about to start, before it has a pid.
_Avoid_: journal, reservation

**Leftover**:
A process tree that could not be confirmed gone, or whose escaped processes could not be looked for, kept on record and looked for again at the next start or when its folder is closed.
_Avoid_: zombie, stray

**Closed folder**:
A folder about to be removed, in which no process starts but those of the owners its remover sets apart (ADR-0244).
_Avoid_: locked folder, reserved folder

**Watchdog**:
A small process the host starts beside its process trees, which reaps them all when the host disappears.
_Avoid_: guardian, supervisor, sentinel

**Output**:
What a short command writes before it exits, which the host reads once the command is gone.
_Avoid_: stdout, result

**Run**:
A short command the host starts and waits on for a caller, which gets back its exit code, its output and its stderr.
_Avoid_: exec, invoke

**Followed output**:
The output of a process that its caller reads while the process still runs, from both of its streams.
_Avoid_: live stdout, tail, pipe

**Input**:
The text handed once to a started process on its standard input, which is then closed.
_Avoid_: stdin, feed

**Dialogue**:
A process whose input stays open, so its caller writes to it while it follows its output.
_Avoid_: conversation, interactive process

**Release**:
Handing a process tree an Open in launch started back to the user, off the record and out of the watchdog's reach.
_Avoid_: detach, disown, abandon
