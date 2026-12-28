# Server self-update

How the organization's server replaces itself with a newer release when an owner or an admin asks, if whoever deployed it allowed that (ADR-0332). `ServerUpdateService` checks the version asked for, asks through `PublishedReleasePort` whether its release is still published, logs who asked, and starts the update through `ServerUpdatePort`, whose adapter `UpdateWays` picks from the `VERDIKT_UPDATES` setting. `src/updater/` is the separate program of the compose way, the only one that reaches Docker: it swaps the container of the server and answers nothing but the server.

## Language

**Update way**:
How a server replaces itself: through Cloud Run, through the updater of its compose project, or not at all, which leaves the update to the person who runs it.
_Avoid_: strategy, provider, method

**Server update**:
The replacement of the running server by a stable release above its own, one at a time, asked for by an owner or an admin.
_Avoid_: upgrade, deployment, rollout

**Updater**:
The small program beside a compose server that pulls the published image of a release, swaps the container of the server for it, and puts the old one back when the new one stops.
_Avoid_: agent, watchtower, sidecar
