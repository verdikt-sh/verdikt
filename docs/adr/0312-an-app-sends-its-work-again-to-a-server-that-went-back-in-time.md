---
status: accepted
---

# 0312 — An app sends its work again to a server that went back in time

An organisation restores its server from last night's backup. Every app had already heard the server acknowledge the work of the day, so its outboxes were empty and nothing sent that work again: its author read "Synced", a colleague read "Synced", and the two did not see the same tasks. A device whose cursor stood past the restored server also skipped what others wrote until the server caught up. [ADR-0311](0311-a-write-the-server-does-not-take-stays-on-the-device-and-holds-nothing-back.md) left this for its own decision. This changes these sections, whose ADRs stay accepted for the rest:

- [ADR-0154](0154-the-notified-comment-cursor-starts-where-the-server-reached-and-never-goes-back.md): the notified comment cursor goes back, to 0, after a server rollback.
- [ADR-0097](0097-the-sync-engine-runs-only-on-triggers-and-numbers-only-on-an-answer.md), "Each answer has one handling, mutation by mutation": an out-of-order answer below the number the server had given starts a resend.
- ADR-0311, the refusals that are dropped: a resolution of a missing thread is kept while this device holds that thread.
- [ADR-0259](0259-a-flow-is-written-and-changed-in-flow-conversations-kept-out-of-the-tasks.md) and [ADR-0286](0286-a-task-goes-back-to-personal-and-its-organisation-is-asked-to-forget-it.md): a withdrawal stays once the server acknowledged it.

**The server opens an epoch at each start.** An epoch is a row of `sync_epoch`: a random id, and the number the organisation's changes had reached. It is opened after the migrations and before a push can be accepted, even when nothing changed since the last one. A pull is told the epoch in which the last change was written, and the number reached; the next pull says both, and the server answers whether it continues that history: it does when it knows that epoch and the next one started at that number or later. A plain restart always does, and so does a backup after which nothing was written, even when the server started again in between: that is why the epoch told is the one of the last change, not the latest. A server restored older does not, however far it went since. Several processes behind a load balancer share the table, so they give one answer. A fixed id would not do: the backup holds it too.

**The app looks at three clues, one file each and one line in `ROLLBACK_CLUES`**: the server does not continue the epoch seen, it knows fewer mutations of this client than it had answered, or it reached less than the cursor. The last two need nothing new from the server, so an older one is noticed too, except by a device with nothing to send that the server has already passed. They run for every server, which leaves no path of its own for an older one (ADR-0007). What the app knew is read before the pull leaves, since a push may go through while it is on its way (ADR-0311) and would look like a clue. `sync.pull` gains an optional `seen` and a nullable `history`; `sync.push` does not change.

**A resend has three phases, saved as it goes.** It first queues again, through the `requeue` of each outbox and without the server, every row this device holds for the organisation, deletions included. It then pulls from 0 before it sends anything, and takes out of the outboxes each row the server holds at the same date or later: the server keeps the last write to arrive, without comparing dates (ADR-0039), so an old copy would replace a newer one. What is left goes through the two lanes of ADR-0311, with their refusals, their retries and their **Unsent write**s. A quit resumes the phase it stopped in. Rows keep their ids (ADR-0003), so nothing is duplicated. A write another device lands between that pull and the push can still be replaced, which is accepted. A document at the same date goes up again with its content, since a backup may miss a blob its database names.

**A thread or a comment waits for its parent as an unsent write.** Sam's comment on Marie's task is refused until Marie's app brings the task back. ADR-0311 already keeps such a write; a pull that brings the parent now sends it at once instead of up to half an hour later. A resolution of a thread the server does not hold is still dropped, except while this device holds that thread.

**A server that contradicts itself is answered less and less often.** A server that keeps going back, such as two servers behind one name on two databases, would have the app resend without end. The first resend starts at once. One more within two days waits ten minutes from the last start, then twice as long each time, a day at most; meanwhile the app says "Syncing", since it knows the server lacks something, and keeps its own rows as they are. What is owed is saved, so a relaunch does not skip the wait.

**What the outboxes do not find goes again too.** A thread a colleague opened and this member resolved is not this member's row, so its outbox gives the resolutions this device holds during a resend only. A **Withdrawal** has no task left in the organisation, so it is kept once acknowledged, marked sent, and queued again: a conversation or a task taken back would otherwise return, and its author could not remove it (ADR-0259, ADR-0286). The server's copies of the conversations of a task taken back are deleted again the same way.

**Comments are told again from the start.** The numbers of the restored server are below the **Notified comment cursor**, so a reply written after the restore would be told to nobody. `ServerRolledBackEvent`, published as soon as a rollback is found, even when the resend has to wait, sets that cursor to 0. A comment this device holds is no arrival, and a **Notified comment** is told once, so the pull from 0 repeats nothing.

**The members are told.** The colleague whose app is closed is the one whose work is missing, and nobody else can send it. The sync status carries `restored` for a week after a resend ends: the page says so once in a toast, then on the page of the organisation.

The state stays in version 2 of the JSON kept in `upload_json`, as optional fields: they are few, and an earlier version reads the rest.

Two things of a colleague's thread are not sent again: that this member reopened it, since nothing says so once it is open, and that this member resolved it, when the colleague's open copy arrives while a resend waits.

A restore therefore does not undo what members wrote: work cancelled on purpose comes back, and is archived or deleted by hand. Work a **Leave** gave back to **Personal** is not sent again, even once the member is back, since nothing of **Personal** leaves the device by itself (ADR-0183).

Rejected: a command the administrator runs after a restore, which is forgotten; a comparison of dates on the server, which contradicts ADR-0039 and does nothing on an older server; epochs opened when the server reconnects to its database, which could write into a restore under way; the first upload made over, which needs the server for each page, stops at a row it refuses and would have its own rules for a missing parent.
