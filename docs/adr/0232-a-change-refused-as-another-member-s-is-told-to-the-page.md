---
status: accepted
---

# 0232 — A change refused as another member's is told to the page

[ADR-0097](0097-the-sync-engine-runs-only-on-triggers-and-numbers-only-on-an-answer.md) has a refused mutation dropped from its outbox, never sent again, with a warning logged with the code. When the server refuses a write as another member's (`SYNC.NOT_OWNER`), that warning was all that happened: the user believed the change was shared while it stayed on this device, and a problem report showed nothing above a warning. This ADR nuances "Refused" in "Each answer has one handling, mutation by mutation" of ADR-0097 for that one code.

The entry is kept as an unsent write rather than dropped, since [ADR-0323](0323-a-write-the-server-does-not-take-stays-on-the-device-and-holds-nothing-back.md).

**The entry is still dropped.** A refusal is acknowledged and the batch moves on, as [ADR-0094](0094-the-server-applies-each-mutation-once-per-client.md) rules; only what the app says about it changes.

**A refusal as another member's is an error, told once per run.** `SyncRefusalService` reads every push answer the engine matched by number. Each task, task activity, comment thread, comment or document row refused as `SYNC.NOT_OWNER` is logged as an `error` with its name, its id, its task and its code once the run ends, then told to the page in one notice per run and organisation through `SyncService.watchRefusalNotices`: the notice names the task when every refusal of the run belongs to one, whose title it reads then, and counts them otherwise. The task of a row is read after the run, never during a push, and a read that fails only warns. A `commentThread.resolve` refused so keeps the rule of [ADR-0104](0104-the-rows-of-other-members-are-kept-apart-from-what-this-mac-writes.md), and every other code keeps the warning of ADR-0097.

**A notice is shown once.** A notice waits in the host until a page reads it, then is gone: a page opened late still sees it, a second page never repeats it. A notice the page has not read yet takes in those of the next runs of its organisation, the refusals summed and the task kept only when both name the same one.

Set aside: adding the refusals to `SyncService.watchStatus`, which replays its last value to every page and would show the notice again after each reconnect; one notice per refused write, which floods after a long offline stretch; naming the first of several tasks, which hides the others.
