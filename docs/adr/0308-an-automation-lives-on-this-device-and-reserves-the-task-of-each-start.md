---
status: accepted
---

# 0308 — An automation lives on this device and reserves the task of each start

A user wants a flow to start by itself, every morning or on demand, with the inputs they gave once. Something has to remember the flow, the inputs and the schedule, start the run, and tell later what became of it. A flow file could carry a schedule, the operating system could hold it, or the organisation's server could run it.

**An automation is a row of this device's database, in a module of its own.** The `automation` module depends on the task, flow and repo modules, and none of them knows it: a task started by an automation is an ordinary task. A schedule in the flow file would start on the machine of everyone who has the repo. A schedule given to the operating system needs an agent installed on each platform, and starts code Verdikt cannot hold back.

**The flow is named, never copied.** An automation keeps the level and the name of its flow and reads it again at the start branch of its repo, after a fresh base (ADR-0268, ADR-0290). It follows the flow as it changes. When the flow, an input, the launch text or the repo is missing or does not fit, the automation is paused with what is missing, and checked again when a repo event says it may be back.

**Every start is an occurrence, written before anything runs.** The row carries the task id the start will use. A stop at any point leaves a row that is still starting, and the next start of the app takes it up with the same id: it finds the task when it exists, and otherwise clears what the cut launch left and makes it. A unique index on the automation and the scheduled time refuses a second occurrence for one time. Only a start that ended in an error takes a new id, once what it left is cleared.

**What nobody approved never starts alone.** The occurrence asks the same launch check as the New task page. Unknown scripts, a missing command, secret or sign-in hold it, and approving it trusts only the fingerprints the user was shown, then checks again. The approval is written on the row, so a stop does not lose it.

**The occurrence keeps the result of its run.** The status on screen is read live from the task; the result, its time and the failed step are copied to the row, because the history must still tell them once the task is archived or gone. Removing an automation keeps its occurrences and its tasks.

**Secret inputs are kept where those of runs already are**, the keychain or its file on a Linux without a keyring, under the id of the automation. The row holds their names alone; an input its flow declares secret later leaves the row at the next start.

**Launches queue per automation, not together.** Two occurrences of one automation start in order. Two automations wait for each other only where git does, on the same repo.

Set aside: a copy of the flow at creation, which would keep running a version its authors fixed; a table of runs beside the flow runs, which would hold the same state twice; one queue for every launch, where a slow fetch would delay all of them.
