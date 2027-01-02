# Automation

The flows the user has this device start with inputs given once, and the history of what each start became (ADR-0308). A **Schedule** or a **Trigger** says what starts one by itself while Verdikt is open, and **Run now** starts it at any time. `AutomationService` creates, changes, turns on or off and removes them, and tells the page which one changed through `watch`. `AutomationCheckService` reads the flow as it is now and decides whether an occurrence starts, is **Held** or finds its automation **Paused**, with `AutomationFitService` for whether its values fit the flow and `OccurrenceCheckService` for one occurrence and its **Trigger event**; `OccurrenceLaunchService` starts it, one occurrence of an automation at a time, and `AutomationService.recovered` gives it, when the app starts, what a stop left starting; `OccurrenceResultService` writes its **Result** from the events of its run. `ScheduleService` reads schedules through `SchedulePort`, which croner implements. `ScheduleFollowService` looks at the schedules when the app starts, when the computer wakes, after a change and on a timer, one look at a time; `ScheduleDueService` writes the run that is **Due** and the **Missed** ones before it, together with **Checked until** (ADR-0309). `TriggerFollowService` has each **Trigger** looked at when the app starts, when the computer wakes, after a change and every so many minutes, one look at a time for one automation and four at a time in all, the longest waiting first, while one the user asks for never waits; `TriggerLookService` runs its tool, and writes what it found, the **Queued** occurrences and the **Trigger reading** together, or nothing when the automation changed or its trigger stopped meanwhile. `TriggerQueueService` starts the next **Queued** occurrence after each look, each change of an automation or of its runs, and when the app starts, and a **Paused** automation is checked again after each look; `RunPlaceService` says whether another run keeps it waiting, and `EventFillDomainService` which **Trigger event** field fills what. `TriggerAnswerService` takes what the user answers to a **Stopped trigger**: it resumes it, queues the events of a **Burst** they chose together with the resumed **Trigger reading**, once however often it is asked, or trusts the version of the tool they were shown and resumes every automation that waited for it. `TriggerViewService` says for the page how each **Trigger** stands; a **Look** that found nothing new, or no network once more, tells no page, so the time of the last one is read again by the page that shows it; the first one after the user resumed a trigger always tells. `OccurrenceArchiveService` archives the task of a **Finished occurrence** nobody is needed for, `ShownTaskService` says which tasks a window shows, and `ArchivedOccurrenceService` lists the archived runs of each automation, apart from the other archived tasks (ADR-0294). The secret inputs are kept where those of runs are, through `FlowSecretService`: the keychain, or its file on a Linux without a keyring. An input its flow declares secret later leaves the row at the next start. `AutomationProblemService` has the notification module tell the user of each **Automation problem** once, compared with what the last occurrence that was tried waited for, and take it back once it is settled; a trigger that still stops for the same reason right after the user resumed it is not told again. It also tells that module which tasks are **Quiet tasks**.

An automation of an organisation has a **Private copy** on its server (ADR-0293). `AutomationOutboxService` keeps what waits for that server, what is changed while signed out included (ADR-0338), and holds it while the server does not take automations, or while a **Trigger** starts it and the server does not keep triggers (ADR-0346); `AutomationCopyService` writes what comes back, and gives the automations back to Personal when the device leaves the organisation. One that **Runs elsewhere** starts nothing here until the user turns it on, which is a **Take-over**.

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
What starts an automation when something happens instead of at a scheduled time: a personal [Tool](../tool/GLOSSARY.md) or one of the automation's repo, which Verdikt runs again and again, the values it is given, **Whose changes count**, and which field of a **Trigger event** fills which input or the launch text. A field is an output of the tool or the `id`, `title`, `at` or `by` of the event, and fills neither a secret nor a skill.
_Avoid_: hook, watcher, listener

**Trigger event**:
One change the tool of a **Trigger** found, known by the id the tool gives it until its tool or the values of its tool change, and kept so that it starts one run at most, with what became of it: already there at the **First reading**, not one of **Whose changes count**, more than 24 hours old or past the 20 newest of a **Look** after a **Gap**, waiting for the user's answer after a **Burst**, or given an occurrence.
_Avoid_: item, finding, notification

**Trigger reading**:
How far the **Trigger** of an automation was read on this device: since when its next **Look** asks, when that look is, why the last ones failed, in words the user can act on, and whether it is a **Stopped trigger**. It ends when the automation is **Off** here or deleted.
_Avoid_: cursor, sync state

**First reading**:
The first good **Look** at a **Trigger**, which notes the events already there and starts none of them. There is another one each time the automation is turned on or is the object of a **Take-over**, and when its tool or the values of its tool change.
_Avoid_: initial sync, baseline

**Key owner**:
The account the key of the tool of a **Trigger** belongs to, as the tool says it: the user, for **Whose changes count**.
_Avoid_: me, token user

**Burst**:
More than 20 events that count, found by one **Look** that follows no **Gap**: none starts, and the user is asked whether to queue all of them, some or none.
_Avoid_: flood, spike, overflow

**Gap**:
A time when Verdikt did not look at a **Trigger** at all, asleep or closed, more than 15 minutes past its rhythm since the last **Look**, good or not, or since the user resumed it; a service that was down or a **Stopped trigger** makes none. A good look right after it queues the 20 newest events that count without asking.
_Avoid_: outage, downtime, blackout

**Stopped trigger**:
A **Trigger** no longer looked at until the user acts: its key was refused, its tool is missing, changed, not trusted or lacks a secret, it found a **Burst**, or it started 20 runs in an hour, in which case the **Queued** occurrences wait too. A service that is down or a computer with no network stops nothing: a service is asked again later and later, and the network every minute.
_Avoid_: paused trigger, broken trigger

**Whose changes count**:
Whose **Trigger event** may start a run: the user's own, those of the people they chose, or everyone's.
_Avoid_: author filter, audience

**Schedule problem**:
Why a cron expression is no **Schedule**: the reason, with the field and the part of it at fault.
_Avoid_: cron error, parse error

**Look**:
One reading of what starts automations: of the schedules of all those that are on, up to one instant, or of the **Trigger** of one of them, by one run of its tool.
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
One scheduled time of an automation, one **Trigger event** that counts, or one **Run now**, and what became of it. The screens call it a run, a word the flow glossary keeps for the **Flow run** an occurrence starts.
_Avoid_: execution, firing, job

**Run now**:
The user's own start of an automation, in or out of its schedule, on or **Off**. It is refused when the flow needs something only a **Trigger event** gives.
_Avoid_: force run, run on demand

**Reserved task**:
The task id an occurrence is written with before anything starts, so that a launch taken up again after a stop makes that task, or finds it, and never a second one.
_Avoid_: task slot, idempotency key

**Queued**:
An occurrence of a **Trigger event** that waits for its turn, with its **Reserved task**, and is no run yet: the oldest event goes first, then the first one the tool printed, once no run of its automation starts, works or is **Held**, while a run that waits for the user's answer or was interrupted lets it go. It stays queued while the automation is **Paused**, and is **Skipped** when the user sets it aside or the automation is **Off** or deleted.
_Avoid_: scheduled, waiting

**Held**:
An occurrence that did not start and waits for the user, on a script, a tool or a `trust-tools` line nobody approved, a command, a secret, a sign-in or a model it lacks, or an error. A newer occurrence takes its place, except for a **Trigger event**: that one keeps it, and the **Queued** ones wait behind it.
_Avoid_: blocked, pending, awaiting approval

**Skipped**:
An occurrence that will never start: the previous one was still working, the user, a newer one or a **Take-over** set it aside, the automation was **Paused**, or what its **Trigger event** gives does not fit the flow.
_Avoid_: ignored, dropped

**Missed**:
The scheduled times that passed with no start, kept as one occurrence with how many they are, a thousand at most, and the first and the last of them.
_Avoid_: lost, overdue

**Paused**:
An automation that cannot start as it is, because its flow, one of its inputs, its launch text or its repo is missing or does not fit.
_Avoid_: suspended, broken automation

**Automation problem**:
What keeps an automation or one occurrence from starting until the user acts: a **Paused** automation, a **Held** occurrence, a **Stopped trigger**, or a tool of a **Trigger** broken for an hour. It stays the same problem while its reason is the same and it names nothing new, and it is told once.
_Avoid_: automation alert, incident, blocker

**Off**:
An automation the user turned off, or one that **Runs elsewhere**: its schedule or its **Trigger** starts nothing here, and what already runs goes on.
_Avoid_: disabled, stopped, inactive

**Private copy**:
What the organisation's server keeps of an automation, its **Trigger** included, for its owner alone.
_Avoid_: shared automation, backup, server automation

**Runs elsewhere**:
Said of an automation that another computer of its owner starts.
_Avoid_: remote automation, foreign, synced automation

**Take-over**:
Turning on here an automation that **Runs elsewhere**, which makes this device the one that starts it. Each one is counted, so that the latest wins.
_Avoid_: transfer, claim, handover

**Result**:
How the flow run of an occurrence ended, kept so that the history still tells it once the task is archived; a failed run that starts again takes it back.
_Avoid_: outcome, exit status

**Finished occurrence**:
One whose run succeeded, or failed before a later run of the same automation succeeded (ADR-0294). The run of a **Trigger event** is one only once it succeeded, and finishes no other, since each has an event of its own (ADR-0348).
_Avoid_: completed run, stale run

**Shown task**:
A task whose page at least one window has open.
_Avoid_: active task, focused task

**Checked until**:
The instant up to which the schedule of an automation was already looked at, so that no time before it is ever due.
_Avoid_: watermark, last check
