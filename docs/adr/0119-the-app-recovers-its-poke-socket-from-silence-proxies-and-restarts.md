---
status: accepted
---

# 0119 — The app recovers its poke socket from silence, proxies and restarts

[ADR-0093](0093-the-server-pokes-over-a-versioned-websocket-outside-openapi.md) has the server poke the app over one WebSocket, and [ADR-0098](0098-the-sync-engine-also-runs-on-a-poke-and-a-wake-and-yields-to-what-waits.md) has the app ask `ServerService.check()` once when that socket closes. Three cases left a connected Mac deaf to the others' writes until its next trigger: a socket a proxy or a sleeping network left half-open, which looks open forever; a proxy that drops the `Upgrade` header, which turns the socket into a plain request; and a server restart, which the one check meets while the server is still down or migrating.

The checks no longer stop after six, and follow every closure, since [ADR-0323](0323-a-write-the-server-does-not-take-stays-on-the-device-and-holds-nothing-back.md).

A series ends once a socket stayed open for two seconds after it heard the server, and the loss of such a socket starts a series of its own, since [ADR-0354](0354-a-connection-that-worked-ends-the-series-of-checks-before-it.md).

This replaces two parts of ADR-0098, which otherwise stands: its section "The socket is not a timer", and the clause of "Set aside" that rules out every timer. It replaces the sentence of [ADR-0034](0034-the-app-learns-the-server-s-state-when-it-calls-it-or-comes-to-the-front.md) "Nothing in the host or the page runs on a timer; the page's only timer is the 2 s it waits before it shows a server that stopped answering", and adds to ADR-0093's sections "The bearer travels in the header" and "Pings find dead sockets". Both stay accepted.

**A silent socket has a deadline.** The server pings each socket every 30 s (ADR-0093). The app gives a socket 75 s (`POKE_SILENCE_LIMIT_MS`, two pings and a half), counted again from its opening and from each ping and poke, and terminates one that heard nothing by then, which then closes as lost. The deadline sends no request; it only notices that the server stopped speaking.

**A proxy that drops the upgrade is named.** A request on the poke path that reaches the server without its `Upgrade` header answers `426 Upgrade Required`, and the server logs a warning that names the proxy. The app logs one too when it reads the 426, and otherwise takes it as any refusal. `docs/self-hosting.md` says what a proxy must pass, and that it must keep an idle socket open for more than 75 s.

**A lost socket starts a bounded series of checks.** A socket closed as signed out still asks `ServerService.check()` once. A socket closed as lost, as when the server restarts, starts a series of checks: the first at once, the next 2, 5, 5, 5, 5, 10, 10, 10 and 60 s apart, each spread by a fifth so that a restarted server does not meet every device at the same moment. The short waits cover the first minute, the time a server takes to restart, so that a server that is back is heard within about 5 s after a short outage, and about 10 s when it lasted more than twenty seconds; the wait after them is that of a server gone for longer. The series ends when a socket is open and heard the server's number by the time the next check is due. A refusal that names a `Retry-After`, such as the 503 of a server still migrating ([ADR-0029](0029-the-server-listens-before-it-migrates.md)), postpones the next check of the series until that wait is over, two minutes at most, and never brings it forward; the series then goes on as before.

**A socket a check reopened still cannot loop.** A socket that a check reopened, and that closes again as signed out or lost before it hears a poke past the one it opened on, asks for no check of its own: it stays closed until the series' next check or the next trigger, so a server that drops every socket right after opening it cannot make the app loop. The end of a series, a wake, a Disconnect or the host's shutdown ends the series and clears that rule, so the next server restart starts a series of its own.

**What runs on a timer.** Nothing in the host or the page polls. The page's one timer is the 2 s it waits before it shows a server that stopped answering; the host's are the poke socket's deadline and the series of checks, a bounded recovery after a lost socket, never a poll.

Set aside: one check alone after a lost socket, which a restarting server answers while it is still down or migrating, so the Mac hears nothing until its next trigger; a series without end, which a server gone for good would keep calling; letting a `Retry-After` bring a check forward, which would call a server that asked for time sooner than the series would have; a ping from the app, a second heartbeat for what the server's pings already prove; a timer that reopens the socket or pulls now and then, which ADR-0034 still rules out.
