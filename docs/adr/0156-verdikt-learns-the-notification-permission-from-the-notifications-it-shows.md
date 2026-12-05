---
status: accepted
---

# 0156 — Verdikt learns the notification permission from the notifications it shows

The Notifications page of Settings says when the system blocks Verdikt's notifications. Electron offers no way to ask macOS whether an app may notify: it asks for the permission itself, the first time it shows a notification, and only tells the app what happened to each one, with a `show` event when macOS took it and a `failed` event when macOS refused it. On Linux there is no permission to ask: Electron hands each notification to the desktop's notification server through libnotify, emits `show` once the server took it, and shows nothing when libnotify is missing, which `Notification.isSupported()` tells.

So the main process infers the permission from those events. It is `unknown` until a notification reaches the system, `allowed` once one shows and `blocked` once one fails, or from the start when `Notification.isSupported()` says the system can show none. The main process reports every change to the host, and reports it again each time the host is ready, so a restarted host never forgets it. _Send a test notification_ always goes to the system, even while Verdikt's window is focused, and answers what the system did with it, so the user can find out at once, and macOS asks for the permission on a notification nobody needed rather than on a real one.

On macOS, the link to Verdikt's page in System Settings is an `x-apple.systempreferences:` URL built from the channel's bundle id, falling back to the Notifications pane for the dev build, which has none. Only `security.ts` hands it to macOS, through a function that opens that protocol and nothing else, so navigation from the page still opens only `http:`, `https:` and `mailto:`. Linux desktops share no such page, so on Linux the page offers no link and the main process opens nothing.

The system notification never names a sound: it is `silent` when the user turned the sound off, or when it follows another notification by less than two seconds, and otherwise leaves the sound to the system, so macOS's Focus and Do Not Disturb silence it, and on Linux the desktop decides whether it plays one. Linux shows no subtitle, so there the main process puts the subtitle on the first line of the body.

We accept that the page says nothing about a block until a notification fails, that a block lifted in System Settings shows only once the next notification reaches macOS, and that on Linux a desktop that hides Verdikt's notifications in its own settings still counts as allowing them.
