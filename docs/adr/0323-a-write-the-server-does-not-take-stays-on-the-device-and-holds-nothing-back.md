---
status: accepted
---

# 0323 — A write the server does not take stays on the device and holds nothing back

A server restored from a backup is covered since [ADR-0324](0324-an-app-sends-its-work-again-to-a-server-that-went-back-in-time.md), and a pull that brings the parent of an unsent write sends that write at once.

One row the server could not save stopped everything. The push that carried it failed whole, the outbox kept it first in line, and the pull and the poke socket, which ran only after the sends, never came: one member stopped receiving the others' work because of one of their own rows. A refused write was the other way round: dropped from its outbox with a line in a log, it stayed on this device for ever while the app said "Synced". A push of a few megabytes on a slow line was cut at 10 s, whatever its size, and began again from zero. This changes these sections, whose ADRs stay accepted for the rest:

- [ADR-0097](0097-the-sync-engine-runs-only-on-triggers-and-numbers-only-on-an-answer.md), "The engine runs only on a trigger", which rules out a timer and a backoff, and "Each answer has one handling, mutation by mutation", which drops a refused write.
- [ADR-0094](0094-the-server-applies-each-mutation-once-per-client.md), where a refused mutation is acknowledged so the batch moves on: the number is still acknowledged, but the app no longer forgets the write.
- [ADR-0098](0098-the-sync-engine-also-runs-on-a-poke-and-a-wake-and-yields-to-what-waits.md), "The socket is not a timer", where a run opens the socket once the outboxes are drained.
- [ADR-0104](0104-the-rows-of-other-members-are-kept-apart-from-what-this-mac-writes.md), "A thread of another member is resolved through its own outbox", where any refused entry is dropped: only the resolutions named below are.
- [ADR-0119](0119-the-app-recovers-its-poke-socket-from-silence-proxies-and-restarts.md), where six checks at most follow a lost socket, and where a socket a check reopened asks for no other.
- [ADR-0125](0125-synced-means-every-outbox-is-empty-and-the-pull-caught-up.md), "Synced has three conditions", and its one retry after a busy answer.
- [ADR-0034](0034-the-app-learns-the-server-s-state-when-it-calls-it-or-comes-to-the-front.md), "never on a timer": the retries below are timers of the host, and exist only while something failed.
- [ADR-0232](0232-a-change-refused-as-another-member-s-is-told-to-the-page.md), "The entry is still dropped".

**Receiving never waits for sending.** A run has two lanes: one sends, the other pulls and keeps the poke socket open. Neither reads what the other gave. A first upload pulls too, as soon as the phases whose rows a pull could overwrite are up. A pulled row older than one this device just sent is set aside, so the two lanes cannot undo each other. The labels of a task carry no date to compare, so a page that holds a task whose labels were sent while it was read is read again.

**The numbers keep their rule.** Pushes still go one at a time, with consecutive numbers, and an unanswered one keeps its number and its digest. A push that failed is sent again in two halves, and so on down to the one row at fault, which steps aside with its reason; the others go on. A push whose answer was lost is sent again once as it was before it is halved, and one pull of a single row then tells a server that is down from one that chokes on this push. When a row turns out to have been applied already, the pull starts again from the cursor that proved it.

**The time limit follows the size.** A push or a document gets the base limit plus one second per 64 KiB sent, 290 s at most, under the 300 s after which Node closes a request. Only the calls of the sync use it.

**A write that is not taken is kept, with one rule per reason.** The outbox entry stays, and a row of `sync_unsent_write` says at which revision it failed, why, how many times and when to try again. `UNSENT_RULES` is that table; the compiler refuses a refusal code without a reason, and a reason without a rule.

| Reason                                                         | Tried again                                                   | Shown                            |
| -------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------- |
| the server failed, took too long, or rejected the call         | alone, 5 s apart, doubling up to 5 min                        | after three tries and one minute |
| the task or thread it belongs to, or its content, is not there | alone, up to 30 min apart, and at once when a parent goes up  | after three tries and one minute |
| another member's, not understood, invalid, or too large        | when the row changes, when the user asks, once after a launch | at once                          |
| its content could not be read on this device                   | alone, up to 30 min apart                                     | after three tries and one minute |
| the organisation has a newer version of the row (overtaken)    | never: the user copies what they need, then dismisses it      | at once                          |

A resolution refused as another member's, or on a thread that is gone, and a deletion under a parent the server does not have are ignored, and so is an overtaken activity entry: there is nothing left to send. Such a write leaves its **Outbox** without counting as saved, so a pull may still bring an older row over it, the deletion of the thread for one. `UNSENT_RULES` holds that too, in `ignored`.

A label and a **Label name** keep the rule of [ADR-0319](0319-a-device-sends-the-label-keys-that-changed-and-its-waiting-change-wins-over-a-pull.md) for a refusal, which `whenRefused` of `SYNCED_KINDS` gives: the change is dropped and the organisation is pulled again from the start, since a kept one would hide the value everyone else sees. One the server fails to save is an **Unsent write** like any other.

A refused write must not overwrite a newer one. When a pull brings a newer version of a row whose refused write still waits for a change, the app takes the newer version, frees the **Outbox** and keeps the refused arguments in `sync_unsent_write`, as **Overtaken**. For the same reason a launch, and a retry the user asks for, receive before they send a refused write again. A version that reaches the server between that pull and the push is still covered by the push: the server keeps the last write it receives, whichever device made it, as it does for every write.

A write made again since the failure goes up like any other.

**Retries never end.** The sends and the pulls each have their own wait, which doubles up to five minutes, spread by a fifth so that a restarted server does not meet everyone at once, and never shorter than the `Retry-After` it gave, two minutes at most. The checks that reopen the socket go on every two minutes, and a server that another call just found down is asked at most once every five seconds. The network coming back, a wake from sleep, the app starting and "Retry" each drop the waits. A write that passes, or a check that finds the server up, also tries again at once the failed writes that rested for 15 s or 60 s, so a repaired server does not wait for the longest delay. Once three writes failed for the first time since the app started with no write answered between them, in one run or in several, the server is taken to be in trouble rather than the rows: the sends try one write at a time, a different one each time, until one passes. A write the server refused, or one this device cannot send, tells nothing of the server, so it is not one of those tried.

**The status says when the live updates are off.** Once three checks went by without a socket that hears the server, seven seconds after it was lost, the sync status carries `live: false` beside its state until one does. A device in that state still sends, and pulls at each check that finds the server up. The page also reads `server.get` again when the sync status it follows becomes offline, or stops being so: the link may drop or come back while the page calls nothing.

**The page says "not sent".** The sync status carries how many writes are not sent, apart from its state, so "Synced" keeps its meaning for all the rest. `sync.listUnsent` says what each one is, by an `UnsentSubjectPort` per kind of row, `sync.unsentText` gives the text to keep a copy of, and `sync.retryUnsent` tries one or all again. `sync.dismissUnsent` forgets one that nothing can send again. A new kind of row is one line in `SYNCED_KINDS`, which gives its table, whether it carries content, whether other rows wait for it, whether its writes carry a date and what a refusal does with it, one `UnsentSubjectPort` in the registry of `sync.module.ts`, and its kind in the SDK with its wording in the page; the compiler refuses the core without the first two.

Consequences: a failing server gets more requests than before, one push of one row every five minutes per device at worst, instead of silence until the next trigger. A device with nothing that failed runs no timer.

Rejected: skipping the number of a row that fails, which would break the once-only rule of ADR-0094; a table of the server for the writes it could not save, which would not help when it is the server that fails; dropping a write after some number of tries, since only the user can say it no longer matters; and showing each failure as it happens, since most pass by themselves within a minute.
