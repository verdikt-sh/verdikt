---
status: accepted
---

# 0155 — The host decides which notifications the main process shows

A notification starts from what the host learns: a hook report of a session, a pull of comments. Only the main process can show it, through Electron's `Notification`, and only it learns from the system whether Verdikt may notify (ADR-0156).

So the core's notification module writes every notification in the host, with its title, subtitle, body, sound and the session or comment thread a click opens, and reads the user's notification preferences before each one: a kind the user turned off is never sent. It hands what is left to a `NotifierPort`, whose adapter the host passes to `CoreNotificationModule.forRoot`, and the host carries each notification to the main process as one `HOST_NOTIFY` message. The main process reads no preference and decides nothing about what to say; it only decides where and how loud: it drops an id it already showed, keeps the sound for the first notification of a burst (none within 2 seconds of the last one that sounded, in the window or through the system alike), sends the notification to the page as a banner while the window is focused, visible and not minimized, and shows it as a system notification otherwise, then reports the permission back. The page drops a banner whose target is already on screen, keeps one banner per session, where a newer one replaces the older unless it is a finished reply and the older one needs the user, and plays the sound main left on the banners it shows; that in-window sound does not follow macOS's Focus or a Linux desktop's Do Not Disturb. The page reads the permission, sends a test notification and, on macOS, opens the system's notification settings through the host's `notification` procedures, which reach the main process the same way; the test notification is the one text the main process writes, since it exists only to learn the permission.

We accept a message to the main process for every notification, and that a notification sent while the main process is gone is lost.
