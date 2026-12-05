---
status: accepted
---

# 0157 — A finished reply is told once its session stays quiet after Stop

The user wants to know when a session finished its reply, but Claude Code's Stop hook does not mean the reply is over: a hook can make Claude Code go on, a background task can still run, and a new prompt can follow at once. Told on every Stop, the user would hear about replies that were not finished, sometimes twice for one reply.

So the session module calls a reply finished only when its Stop hook report is followed by no other hook report of the session for 1.5 s, and never when the Stop says Claude Code still waits on background work. `SessionReplyFinishService` then publishes `SessionReplyFinishedEvent` with the reply's last message, once until the next reply starts, and the notification module tells it. The finished reply is aimed at the session the hook report came from, never at the session the page shows.

We accept that a finished reply is told 1.5 s late, and that one whose Stop is the last report the host hears before it stops is never told.
