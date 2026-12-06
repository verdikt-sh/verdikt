---
status: accepted
---

# 0165 — A session keeps one system notification, cleared when the user views it

ADR-0155 lets the main process show every notification the host sends as a system notification while the window is not in front. A session that finished three replies and asked once while the user was away then left four entries in Notification Center, three of them already stale, and they stayed there after the user had read the session in Verdikt.

This partly replaces ADR-0155, in what the main process does with a system notification; what the host decides and how it reaches the main process stay as ADR-0155 says.

The main process keeps at most one system notification per session. A newer one of the same session closes the one it held and takes its place, except that a finished reply never replaces one that needs the user: while that one is held, a finished reply of the same session shows nothing and plays nothing, as a banner does in the window. A comment's system notification is not grouped, since each names another thread. A notification sent as a banner leaves the system one alone.

Viewing a session clears it. The page already tells the host, with `ViewSessionCommand`, which session it shows while the window is in front; the session module now publishes `SessionViewedEvent` for it, and the notification module answers with `NotifierPort.clearSession`, which the host carries to the main process as one `HOST_CLEAR_SESSION_NOTIFICATIONS` message. So the window coming back to the front on a session clears that session's notification too, and the page needs no procedure of its own.

We accept that a system notification the user dismissed in Notification Center may stay held until the session is viewed, its notification clicked or a newer one of it replaces it, since Electron does not always report that dismissal; while a held one needs the user, a finished reply of that session is not shown. Answering the request means viewing the session, which clears it.
