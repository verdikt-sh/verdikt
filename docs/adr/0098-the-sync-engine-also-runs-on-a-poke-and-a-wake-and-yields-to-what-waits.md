---
status: accepted
---

# 0098 — The sync engine also runs on a poke and a wake, and a pulled row yields to what waits

[ADR-0097](0097-the-sync-engine-runs-only-on-triggers-and-numbers-only-on-an-answer.md) lists the triggers of `SyncEngineService`, all of them on the sending side. [ADR-0093](0093-the-server-pokes-over-a-versioned-websocket-outside-openapi.md) has the server poke a connected app over a WebSocket, and [ADR-0034](0034-the-app-learns-the-server-s-state-when-it-calls-it-or-comes-to-the-front.md) rules out a timer. This ADR replaces the trigger list of ADR-0097, its section "The engine runs only on a trigger", and fixes how the engine receives: when it pulls, how a pulled row meets what this Mac holds, and where the cursor lives. The rest of ADR-0097 stands.

The engine opens the socket and pulls beside its sends, not after them, since [ADR-0322](0322-a-write-the-server-does-not-take-stays-on-the-device-and-holds-nothing-back.md).

**The triggers.** The engine runs when the host starts, on `ServerStateChangedEvent`, `ServerCheckedEvent`, `TaskSavedEvent` and `CommentThreadSavedEvent`, as before, and now also on a poke and on `WakeSyncCommand`. The desktop sends `WakeSyncCommand` when the Mac wakes from sleep (`powerMonitor` `resume`, through the host's `HOST_WAKE` message), and the page sends it through `sync.wake` when the browser says the network came back (`online`). The command closes the poke socket it presumes dead and checks the server; a check that fails is logged, and the socket stays closed until the next trigger. One run goes at a time, as ADR-0097 says.

**The socket is not a timer.** Once the outboxes are drained, a run opens one poke socket if none is open. A closure never reopens it by itself: a socket closed as signed out or lost asks `ServerService.check()` once, whose `ServerCheckedEvent` runs the engine, which opens a new one; a socket refused or never opened waits for the next trigger. A socket that such a check reopened, and that closes again as signed out or lost before it hears a poke past the one it opened on, asks for no check: it stays closed until the next trigger, so a server that drops every socket right after opening it cannot make the app loop. A wake clears that rule.

**When it pulls.** A run pulls when a poke went past the cursor, and once after each socket it opens, the host's start included: rows that arrived while no socket was open come in even when the server sends nothing on opening. It pulls page after page while the server says there is more, and stops on the first failure until the next trigger.

**How a pulled row meets this Mac.** Only the rows of the member this Mac is attached as apply; those of other members are skipped, and the cursor still moves past them. A row whose outbox entry still waits yields: the local version is sent later and wins. A row whose `updatedAt` equals the local one is the echo of this Mac's own write and changes nothing. A row that applies keeps the server's `updatedAt`, writes no outbox entry and publishes no `TaskSavedEvent` or `CommentThreadSavedEvent`, so a pull never sends anything back. A task applies only when it is already on this Mac; comment threads and comments apply only on a task on this Mac. A skipped or unreadable row is logged, and the cursor moves past it.

**Where the cursor lives.** The cursor is the `cursor` column of the `sync_organisation` row of the organisation, the value the server answered, never a maximum the app computes, saved after the rows of the page are applied: a stop between the two pulls the same page again, which applies the same way. Each pull that brought rows of the member makes the sync status the page follows count one more, and the page reads its tasks and comments again.

Set aside: a timer that reopens the socket or pulls now and then, which ADR-0034 rules out; trusting the frame the server sends on opening alone to catch up, which a socket that never got it would miss; applying a pulled row over one whose write still waits, which would lose that write once it is sent.

[ADR-0104](0104-the-rows-of-other-members-are-kept-apart-from-what-this-mac-writes.md) replaces two sentences of "How a pulled row meets this Mac": the rows of other members now apply, to tables of their own.

[ADR-0119](0119-the-app-recovers-its-poke-socket-from-silence-proxies-and-restarts.md) replaces the section "The socket is not a timer" and the clause of "Set aside" that rules out every timer: a silent socket has a deadline, and a lost socket starts a bounded series of checks.

[ADR-0125](0125-synced-means-every-outbox-is-empty-and-the-pull-caught-up.md) adds to "When it pulls": a run also pulls when the `reached` of a push answer or of a pull page went past the cursor, so the echo of a push comes in the run that sent it.
