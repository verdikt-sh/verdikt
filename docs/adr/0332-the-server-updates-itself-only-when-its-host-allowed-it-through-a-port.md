---
status: accepted
---

# 0332 — The server updates itself only when its host allowed it, through a port

An admin learned that their server was behind only when sharing paused, and then had to open a terminal on the machine that runs it. The app already knows the newest release and the version of each server, so a button could do it. But a server that can replace itself is also a server that, once taken over, can do more than answer its members.

**Whoever hosts the server chooses.** `VERDIKT_UPDATES` names the way: `none` by default, `compose` or `cloud-run`. Nothing turns a way on by itself, and a setting that cannot work stops the start with the reason. Without a way, the button of the app still leads somewhere: a dialog with the commands to run by hand.

**One port, `ServerUpdatePort`, in the server.** It names its way, starts an update to a version, and reads the update its host runs or ran last. The host keeps the state, never the server's database: the server that started the update is gone when it ends.

- **Cloud Run**: the server asks the Cloud Run Admin API, with the token of its own service account, to change the tag of its own image, and nothing else of the service. The old revision keeps serving until the new one is ready.
- **Docker compose**: the server never reaches the Docker socket. A second program of the same image, the **Updater**, holds it, in a service of its own that the compose profile `updates` turns on. It shares a private network and a secret with the server, and does one thing: pull a published version of the official image and put the server's container back with it, or the old one when the new one crashes.

**The client names a version, never an image.** Only an owner or an admin may ask (`server:update`), checked on the server. The version is a plain `X.Y.Z` above the one that runs; the server checks it, and the updater checks it again without trusting the server. One update runs at a time. Each request is logged with who asked, and each result by what ran it.

**The app decides nothing for the server.** It offers the newest stable release, never a beta, whatever channel the app follows. It says before the update what the releases in between break, read from the "BREAKING CHANGES" section release-please writes, as plain text. It keeps the update it started, so a restart of the app does not lose it, and gives up waiting after a while with a message rather than spin. One card of the sidebar tells of the app and of the server; the server part can be dismissed until the next version, since the settings of the organisation keep the button.

This adds to [ADR-0117](0117-releases-are-cut-by-release-please-and-signed-ad-hoc.md), whose notice of a newer release now also covers the server.

**What it costs.** Cloud Run has no right narrower than `run.services.update` on one service: a server someone took over could change its own service, its settings and its secrets' versions included, though no other service. The Docker socket is root on the machine, so whoever takes over the updater holds the machine; that is why it answers one question, on a network only the server joins. A migration moves the database forward only: when the new version migrates, then fails, the old one refuses the database, and only a backup brings it back.

Rejected: the socket in the server's container, which gives root to anything that breaks into it; Watchtower and the like, which update when they choose, any image, with no word on what breaks; an image name or an address sent by the app; an update the server starts by itself; a step that repairs what a release breaks, left for later.
