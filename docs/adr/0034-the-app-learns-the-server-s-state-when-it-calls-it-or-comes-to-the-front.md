---
status: accepted
---

# 0034 — The app learns the server's state when it calls it or comes to the front, never on a timer

A connected app shows whether its organisation's server answers and whether the session still holds: the banner on the app's screens, "Unreachable" in Settings, the way back to solo mode when the server revokes the session. The idle budget forbids any request in 30 s without a change, and the host has no channel yet to push a state to the page.

The host retries on a timer while a call of the sync has failed, since [ADR-0311](0311-a-write-the-server-does-not-take-stays-on-the-device-and-holds-nothing-back.md). The page also reads `server.get` again when the sync status it follows becomes offline, or stops being so: the link may drop or come back while the page calls nothing.

**The host learns the state from its own calls.** The answer to every authenticated call, the check's included, goes through one method of `ServerService`, which sets the link to reachable when the server answers, to unreachable when it does not, and forgets the session when the server no longer authorizes it. An answer counts only for the session it was asked for: when that session ended or was replaced while the call was out, the answer changes nothing. The link starts unchecked at each launch, and the first call of a launch checks the server once before it goes out. `server.check` asks the compatibility then, unless the versions do not go together, who holds the session; while they do not, every authenticated call is refused without reaching the server. The incompatibility is kept with the session, so it holds across relaunches until a compatibility answer lifts it, and an unanswered call never creates nor lifts it. An unreachable server is a state it records, never an error it raises, and only a revoked session fails it, with `SERVER.SESSION_ENDED`. Checks asked at the same time share one call, and a Connect starts the next check afresh.

**The page asks, the host answers from memory.** `server.get` never calls the server: it answers the session, the link and the incompatibility the host knows. The page calls `server.check` the first time it renders connected, on the window's `focus` event and on "Retry", and every page hook that called the server invalidates `server.get` and `sync.mode` when the call ends, whether it succeeded or not. Nothing in the host or the page runs on a timer; the page's only timer is the 2 s it waits before it shows a server that stopped answering.

Set aside: polling the server, which the idle budget forbids; a `watchServer` stream from the host, the first stream procedure of the contract for a state that changes here only when the page itself called, which the sync brings with its websocket; relaying the main process's `browser-window-focus` through the preload, three files of plumbing for an event the page already receives; TanStack Query's `focusManager`, which would refetch every query at each focus where one call is enough.

[ADR-0119](0119-the-app-recovers-its-poke-socket-from-silence-proxies-and-restarts.md) replaces the sentence saying nothing runs on a timer: the host also gives the poke socket a deadline and checks the server in a bounded series after a lost socket, and still polls nothing.
