# Automation

The flows the user has this device start with inputs given once, and the history of what each start became (ADR-0308). Today **Run now** alone starts one: a **Schedule** is kept, checked and previewed, and no clock follows it yet. `AutomationService` creates, changes, turns on or off and removes them, and tells the page which one changed through `watch`. `AutomationCheckService` reads the flow as it is now and decides whether an occurrence starts, is **Held** or finds its automation **Paused**; `OccurrenceLaunchService` starts it, one occurrence of an automation at a time, and takes up after a stop what was starting; `OccurrenceResultService` writes its **Result** from the events of its run. `ScheduleService` reads schedules through `SchedulePort`, which croner implements. The secret inputs are kept where those of runs are, through `FlowSecretService`: the keychain, or its file on a Linux without a keyring. An input its flow declares secret later leaves the row at the next start.

## Language

**Automation**:
A flow, the inputs or the launch text it is given and a **Schedule**, which one person has this device start on one repo. Its flow is known by its level and its name, and is read again at each start.
_Avoid_: routine, scheduled task, recurring task, cron job

**Schedule**:
The five-field cron expression that says when an automation is due, read in the time zone this device is in.
_Avoid_: recurrence, frequency, timetable

**Schedule problem**:
Why a cron expression is no **Schedule**: the reason, with the field and the part of it at fault.
_Avoid_: cron error, parse error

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
An occurrence that did not start and waits for the user, on a script nobody approved, a command, a secret, a sign-in or a model it lacks, or an error. An automation has one at most: a newer one takes its place.
_Avoid_: blocked, pending, awaiting approval

**Skipped**:
An occurrence that will never start: the previous one was still working, the user or a newer one set it aside, or the automation was **Paused**.
_Avoid_: ignored, dropped

**Missed**:
The scheduled times that passed with no start, kept as one occurrence with how many they are and the last of them.
_Avoid_: lost, overdue

**Paused**:
An automation that cannot start as it is, because its flow, one of its inputs, its launch text or its repo is missing or does not fit.
_Avoid_: suspended, broken automation

**Off**:
An automation the user turned off: its schedule starts nothing, and what already runs goes on.
_Avoid_: disabled, stopped, inactive

**Result**:
How the flow run of an occurrence ended, kept so that the history still tells it once the task is archived; a failed run that starts again takes it back.
_Avoid_: outcome, exit status

**Checked until**:
The instant up to which the schedule of an automation was already looked at, so that no time before it is ever due.
_Avoid_: watermark, last check
