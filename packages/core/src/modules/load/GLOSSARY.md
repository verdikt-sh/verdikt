# Load

The load module keeps a history of how much CPU and memory each task, each repo and Verdikt itself took on this device, so a later screen or the organisation's server can show what a task costs to run. Every ten seconds `LoadSamplerService` reads the process table through `ProcessService.snapshot()`, puts each process in one **Load group** with `LoadGroupDomainService`, reads the **Usage** of the processes it kept through the process usage port, and adds one **Sample** per group. It also lists the running containers over Docker's unix socket and counts each one that belongs to a task in that task's container **Part**; when Docker does not answer it goes on without containers and tries again thirty seconds later. Once a minute `LoadHistoryService` writes the minutes it holds into `load_minute`, one row per group, and when an hour has ended it makes the **Roll-up** of that hour into `load_hour`; it deletes minutes older than seven days and hours older than ninety (ADR-0170). `LoadAnnotationService` writes an **Annotation** into `load_annotation` each time something that may explain a change of load takes a new value. For a member who shares, `LoadUploadService` sends the ended hours to the organisation's server, every hour and each time the link to it changes (ADR-0171). The tables, their units and example queries are in `docs/load-history.md`.

## Language

**Load**:
The CPU and memory a group of processes takes, as a share of one core and as bytes held.
_Avoid_: metrics, stats, consumption

**Load group**:
The task, repo or Verdikt itself that a process's load is counted for, with the **Part** of it the process belongs to; a process is in one group at most.
_Avoid_: bucket, category, owner

**Part**:
The side of a task a share of its load comes from: its sessions, its scripts, its containers, the other processes working in its worktree, or the whole of it.
_Avoid_: kind, type, component

**Usage**:
The CPU time a process or a container has spent since it started and the memory it holds now, as the system reports them; a **Sample** is worked out from two usages read a tick apart.
_Avoid_: counters, accounting

**Sample**:
The load of one **Load group** at one tick of the sampler: the CPU share since the last tick and the memory held now.
_Avoid_: reading, measurement, data point

**Roll-up**:
The row that sums up one hour of one **Load group**: the median of its minutes' medians, the highest of their peaks and how many minutes it had.
_Avoid_: aggregate, summary, compaction

**Annotation**:
A fact about the device or a task that may explain a change of load: the app version, the **Machine**, a task turned on or off, a script run with the fingerprint of its bytes, the commit and branch a task's worktree is on, the skills and flows its sessions run, and whether Docker answers.
_Avoid_: event, marker, note

**Load sharing**:
A member's agreement to send the load of this device to their organisation's server, for one membership and from the moment they gave it.
_Avoid_: consent, opt-in, telemetry

**Load upload**:
The sending of this device's ended hours of load, with their **Annotations**, to the organisation's server, under a **Load sharing**.
_Avoid_: sync, export, report
