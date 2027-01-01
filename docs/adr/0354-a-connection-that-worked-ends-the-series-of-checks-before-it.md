---
status: accepted
---

# 0354 — A connection that worked ends the series of checks before it

A lost poke socket starts a series of checks, each further from the last, so that a server in trouble is asked less and less ([ADR-0119](0119-the-app-recovers-its-poke-socket-from-silence-proxies-and-restarts.md)). Only the next check of that series ended it once a socket was open again. When the connection was lost a second time before that check, the app went on with the old series: after an outage of 45 s, a short cut left the app deaf for the rest of a wait of a minute, and later of two. A phone's hotspot in a train, a VPN and a proxy that restarts twice cut a connection this way, and the system announces no change of network for any of them.

**A socket that heard the server and stayed open for two seconds ends the series when it closes.** Its loss then starts a series of its own: a check at once, the next about 2 s later, and so on.

**A socket that closes sooner changes nothing.** The app keeps the pace it had, so a server that drops every socket as it opens is asked less and less, as ADR-0119 wanted. A check that comes due while a socket is younger than that waits for the rest of the two seconds: it used to end the series there, so a server that dropped its sockets a moment later was asked every few seconds without end.

This replaces two rules of ADR-0119. In "A lost socket starts a bounded series of checks", the series ends when a socket is open and heard the server's number by the time the next check is due: it must also have stayed open for two seconds. In "A socket a check reopened still cannot loop", such a socket asks for no check of its own until it hears a new poke: it also asks for one when it stayed open for two seconds. The rest of ADR-0119 stands, `Retry-After` included.

Set aside: ending the series as soon as a socket hears the server, which would let a server that drops each socket at once make every app ask without a pause; a shorter longest wait, which would call a server that is really down more often for the sake of those that are not.
