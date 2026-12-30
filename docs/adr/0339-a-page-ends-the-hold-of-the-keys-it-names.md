---
status: accepted
---

# 0339 — A page ends the hold of the keys it names

Extends [ADR-0146](0146-the-main-process-holds-the-keys-typed-after-a-shortcut-that-opens-a-field.md); the rest of it stands.

A field also says it is ready when it closes. That message crosses to the main process while the user types, so with the command menu closed and opened again at once, the ready of the first menu arrived after the second ⌘K. The main process took it for the second menu's, let the keys go before the new field was there, and the query was lost.

So each hold has a number, never used twice while the app runs. The main process sends it with the shortcut that starts the hold, and `verdikt:typing-ready` carries it back. A ready that names no hold, or another than the one in progress, releases nothing. The SDK's client keeps the number of the last hold it heard of and names it, so a screen still only says that its field is ready.

We accept that a ready lost or late leaves the keys waiting for the one second of ADR-0146, rather than sending them to the wrong place.
