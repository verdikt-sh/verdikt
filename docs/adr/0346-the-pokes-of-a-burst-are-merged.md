---
status: accepted
---

# 0346 — The pokes of a burst are merged

The server poked every open app after each commit that moved the organisation. A device that sends 1,000 queued changes commits 1,000 times in a few seconds, and every other device pulled again and again for as long as that lasted, each pull costing the server about 17 queries, for rows one pull would have brought together.

This replaces, in [ADR-0093](0093-the-server-pokes-over-a-versioned-websocket-outside-openapi.md), "after each commit that moves it" of "A frame carries only the reached number". The rest of ADR-0093 holds, the number sent when a socket opens included.

**The first poke leaves at once, and the next ones wait.** A change that comes after a quiet spell is announced as soon as it is committed. Those that come within the spacing of a poke are announced together at its end, by the highest number reached. The last change of a burst is therefore always announced, at most one spacing late.

**The spacing grows with the open sockets.** It is 5 ms per socket of the organisation, at least 100 ms and at most 1 s: 100 ms up to 20 apps, 500 ms for 100. Every app pulls at the same moment, and a pull costs the server 2 to 3 ms of processor. A spacing shorter than the time those pulls take merges nothing: the apps are still pulling when the next poke comes. With 100 apps, 250 ms spared 14% of the queries of a long queue, and 500 ms spared 87% of them.

**The spacing belongs to the organisation, not to each socket.** Every socket hears of the same changes at the same moment, so one timer serves them all, and a socket that leaves meanwhile has nothing of its own to cancel. Each server process spaces its own pokes.

**The contract does not change.** A frame is only a hint with a number, and the app of any version already pulls up to the latest one. No app needs an update.

The trade-off: a change made right after another one, such as the comment that opens a thread, sent with it, can be seen up to one spacing later than before.

Set aside: one spacing for every size, which is either useless to a large organisation or needlessly slow in a small one; waiting before the first poke, which merges more and delays every ordinary change; one notification per push instead of one per mutation, which would leave committed changes unannounced when the server stops in the middle of a push, and would not merge the changes of several members.
