---
status: accepted
---

# 0201 — A macOS app outside the Applications folder downloads no update

A Verdikt opened from its quarantined download runs translocated: macOS copies it to a read-only folder under `/AppTranslocation/` and runs that copy. Squirrel.Mac cannot replace a read-only app, so an update it downloads there never installs, and the notice offers a restart that brings back the same version.

**Outside the Applications folder, no download.** On macOS, a build that ADR-0200 lets download, but whose `process.execPath` holds `/AppTranslocation/` or for which `app.isInApplicationsFolder()` is false, gets no feed from `UpdateFeeds`: the main process logs the reason and `UpdateBroker` downloads nothing. It tells the page instead that updates are blocked, with the block `outside-applications`, on `UPDATE_BLOCKED_MESSAGE` of the Electron bridge, next to `UPDATE_READY_MESSAGE`.

**The move is offered, never forced.** Before its window opens, the app asks once per run whether to move it to the Applications folder ("Move to Applications" or "Not now"), through `app.moveToApplicationsFolder`, which quits and starts the moved app. The newer release notice then reads "Move Verdikt to Applications to update automatically", offers the same move (`APP_MOVE_REQUEST`) and keeps its link to the release's page. Each release channel moves only its own bundle, `Verdikt.app` or `Verdikt Beta.app`: when the Applications folder already holds an app under that name, it is replaced only when its `CFBundleIdentifier` is the running channel's app id, and kept otherwise.

This adds to ADR-0200's "The release module finds, the main process downloads" a case where a signed build never downloads; the rest of ADR-0200 stands.

Rejected: downloading anyway and failing at the restart, which is the bug; moving the app without asking, which would quit an app the user just opened; replacing whatever app the Applications folder holds under the same name, which could replace the other channel's app or the user's own copy.
