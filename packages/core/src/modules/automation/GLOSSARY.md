# Automation

The flows the user has this device start with inputs given once, and the history of what each start became (ADR-0308). A **Schedule** or a **Trigger** says what starts one by itself while Verdikt is open, and **Run now** starts it at any time. `AutomationService` creates, changes, turns on or off and removes them, and tells the page which one changed through `watch`. `AutomationCheckService` reads the flow as it is now and decides whether an occurrence starts, is **Held** or finds its automation **Paused**; `OccurrenceLaunchService` starts it, one occurrence of an automation at a time, and `AutomationService.recovered` gives it, when the app starts, what a stop left starting; `OccurrenceResultService` writes its **Result** from the events of its run. `ScheduleService` reads schedules through `SchedulePort`, which croner implements. `ScheduleFollowService` looks at the schedules when the app starts, when the computer wakes, after a change and on a timer, one look at a time; `ScheduleDueService` writes the run that is **Due** and the **Missed** ones before it, together with **Checked until** (ADR-0309). `OccurrenceArchiveService` archives the task of a **Finished occurrence** nobody is needed for, `ShownTaskService` says which tasks a window shows, and `ArchivedOccurrenceService` lists the archived runs of each automation, apart from the other archived tasks (ADR-0294). The secret inputs are kept where those of runs are, through `FlowSecretService`: the keychain, or its file on a Linux without a keyring. An input its flow declares secret later leaves the row at the next start. `AutomationProblemService` has the notification module tell the user of each **Automation problem** once, compared with what the last occurrence that was tried waited for, and take it back once it is settled; it also tells that module which tasks are **Quiet tasks**.

An automation of an organisation has a **Private copy** on its server (ADR-0293). `AutomationOutboxService` keeps what waits for that server, what is changed while signed out included (ADR-0338), and holds it while the server does not take automations, or while a **Trigger** the server could not keep starts it; `AutomationCopyService` writes what comes back, and gives the automations back to Personal when the device leaves the organisation. One that **Runs elsewhere** starts nothing here until the user turns it on, which is a **Take-over**.

## Language

**Automation**:
A flow, the inputs or the launch text it is given and what starts it, a **Schedule** or a **Trigger**, which one person has one of their computers run on one repo. Its flow is known by its level and its name, and is read again at each start.
_Avoid_: routine, scheduled task, recurring task, cron job

**Automation agent**:
The [Agent](../agent-provider/GLOSSARY.md) an automation keeps, with its model, effort, permission mode and fast mode, for the steps of its flow that name none; an automation that keeps none leaves them to the default agent (ADR-0331, ADR-0333).
_Avoid_: runner, executor

**Schedule**:
The five-field cron expression that says when an automation is due, read in the time zone this device is in.
_Avoid_: recurrence, frequency, timetable

**Trigger**:
What starts an automation when something happens instead of at a scheduled time: a [Tool](../tool/GLOSSARY.md) Verdikt runs again and again, the values it is given, **Whose changes count**, and which field of an **Event** fills which input or the launch text.
_Avoid_: hook, watcher, listener

**Event**:
One thing the tool of a **Trigger** found, known by the id the tool gives it.
_Avoid_: item, finding, notification

**Whose changes count**:
Whose **Event** may start a run: the user's own, those of the people they chose, or everyone's.
_Avoid_: author filter, audience

**Schedule problem**:
Why a cron expression is no **Schedule**: the reason, with the field and the part of it at fault.
_Avoid_: cron error, parse error

**Look**:
One reading of the schedules of every automation that is on, up to one instant.
_Avoid_: tick, poll, scan

**Due**:
Said of the latest scheduled time that passed since **Checked until**, the only one that starts a run.
_Avoid_: triggered, expected

**Catch-up**:
An occurrence that starts more than a minute after its scheduled time.
_Avoid_: backfill, retry, late run

**Late reason**:
Why a scheduled time passed with no start: the computer was asleep, or Verdikt was closed. Absent when the app knows of neither.
_Avoid_: delay cause

**Occurrence**:
One scheduled time of an automation, or one **Run now**, and what became of it. The screens call it a run, a word the flow glossary keeps for the **Flow run** an occurrence starts.
_Avoid_: execution, firing, job

**Run now**:
The user's own start of an automation, in or out of its schedule, on or **Off**.
_Avoid_: force run, run on demand

**Reserved task**:
The task id an occurrence is written with before anything starts, so that a launch taken up again after a stop makes that task, or finds it, and never a second one.
_Avoid_: task slot, idempotency key

**Held**:
An occurrence that did not start and waits for the user, on a script, a tool or a `trust-tools` line nobody approved, a command, a secret, a sign-in or a model it lacks, or an error. An automation has one at most: a newer one takes its place.
_Avoid_: blocked, pending, awaiting approval

**Skipped**:
An occurrence that will never start: the previous one was still working, the user, a newer one or a **Take-over** set it aside, or the automation was **Paused**.
_Avoid_: ignored, dropped

**Missed**:
The scheduled times that passed with no start, kept as one occurrence with how many they are, a thousand at most, and the first and the last of them.
_Avoid_: lost, overdue

**Paused**:
An automation that cannot start as it is, because its flow, one of its inputs, its launch text or its repo is missing or does not fit.
_Avoid_: suspended, broken automation

**Automation problem**:
What keeps an automation or one occurrence from starting until the user acts: a **Paused** automation, or a **Held** occurrence. It stays the same problem while its reason is the same and it names nothing new, and it is told once.
_Avoid_: automation alert, incident, blocker

**Off**:
An automation the user turned off, or one that **Runs elsewhere**: its schedule starts nothing here, and what already runs goes on.
_Avoid_: disabled, stopped, inactive

**Private copy**:
What the organisation's server keeps of an automation, for its owner alone.
_Avoid_: shared automation, backup, server automation

**Runs elsewhere**:
Said of an automation whose schedule belongs to another computer of its owner.
_Avoid_: remote automation, foreign, synced automation

**Take-over**:
Turning on here an automation that **Runs elsewhere**, which makes this device the one that starts it. Each one is counted, so that the latest wins.
_Avoid_: transfer, claim, handover

**Result**:
How the flow run of an occurrence ended, kept so that the history still tells it once the task is archived; a failed run that starts again takes it back.
_Avoid_: outcome, exit status

**Finished occurrence**:
One whose run succeeded, or failed before a later run of the same automation succeeded (ADR-0294).
_Avoid_: completed run, stale run

**Shown task**:
A task whose page at least one window has open.
_Avoid_: active task, focused task

**Checked until**:
The instant up to which the schedule of an automation was already looked at, so that no time before it is ever due.
_Avoid_: watermark, last check
