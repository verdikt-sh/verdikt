# Load

The load module keeps a history of how much CPU and memory each task, each repo and Verdikt itself took on this device, so a later screen or the organisation's server can show what a task costs to run. Every ten seconds `LoadSamplerService` reads the process table through `ProcessService.snapshot()`, puts each process in one **Load group** with `LoadGroupDomainService`, reads the **Usage** of the processes it kept through the process usage port, and adds one **Sample** per group. It also lists the running containers over Docker's unix socket and counts each one that belongs to a task in that task's container **Part**; when Docker does not answer it goes on without containers and tries again thirty seconds later. Once a minute `LoadHistoryService` keeps the **Load minutes** it holds, and when an hour has ended it makes the **Roll-up** of that hour; it drops load minutes older than seven days and roll-ups and annotations older than the days `DeviceStorageService.loadDays` gives, ninety unless the user chose otherwise, and never those an organisation still waits for, a year at most, as `UnsentLoadService` tells (ADR-0170, ADR-0352). `LoadAnnotationService` keeps an **Annotation** each time something that may explain a change of load takes a new value. For each organisation the member shares with, `LoadUploadService` sends the ended roll-ups to its server, every hour and each time the link to it changes, and keeps the **Upload position** of each call the server stored (ADR-0171, ADR-0185). `LoadSharingService` tells each organisation the device is connected to whether it has a **Load sharing**, at each check of its server and when what is sent changes (ADR-0195); `LoadSharerService` alone decides, for both, which organisations the load is shared with, from the choice of the member the device storage keeps for each (ADR-0355). Hours of a time it was turned off are never sent. Each of the four is an aggregate behind its own repository: `LoadMinuteRepository` (`load_minute`), `RollUpRepository` (`load_hour`), `AnnotationRepository` (`load_annotation`) and `LoadUploadRepository` (`load_upload`). The tables, their units and example queries are in `docs/load-history.md`.

## Language

**Load**:
The CPU and memory a group of processes takes, as a share of one core and as bytes held.
_Avoid_: metrics, stats, consumption

**Load group**:
The task, repo or Verdikt itself that a process's load is counted for, with the **Part** of it the process belongs to; a process is in one group at most.
_Avoid_: bucket, category, owner

**Part**:
The side of a task a share of its load comes from: its sessions, its scripts, its containers, the other processes working in its worktree or its lane worktrees, or the whole of it.
_Avoid_: kind, type, component

**Usage**:
The CPU time a process or a container has spent since it started and the memory it holds now, as the system reports them; a **Sample** is worked out from two usages read a tick apart.
_Avoid_: counters, accounting

**Sample**:
The load of one **Load group** at one tick of the sampler: the CPU share since the last tick and the memory held now.
_Avoid_: reading, measurement, data point

**Load minute**:
The load of one **Load group** over one minute: its typical and highest CPU share and memory, and how many **Samples** it had.
_Avoid_: minute summary, row

**Roll-up**:
The load of one **Load group** over one ended hour: its typical and highest CPU share and memory, and how many **Load minutes** it had.
_Avoid_: hour summary, aggregate, compaction

**Annotation**:
A fact about the device or a task, true from a moment on, that may explain a change of load: the app version, the **Machine**, a task turned on or off, a script run with the fingerprint of its bytes, the commit and branch a task's worktree is on, the skills and flows its sessions run, personal ones included, and whether Docker answers.
_Avoid_: event, marker, note

**Load sharing**:
A member's agreement to send the load of this device to one organisation's server, for one membership and from the moment they gave it, or came back to the organisation.
_Avoid_: consent, opt-in, telemetry

**Load upload**:
The sending of this device's **Roll-ups**, with their **Annotations**, to the organisation's server, under a **Load sharing**.
_Avoid_: sync, export, report

**Upload position**:
How far the **Load upload** of one membership went: the last **Roll-up** the server stored, by its hour and **Load group**, so a cut call resumes after it and never sends a stored roll-up again.
_Avoid_: cursor, offset, watermark
