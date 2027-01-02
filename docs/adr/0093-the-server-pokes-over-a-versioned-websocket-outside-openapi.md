---
status: accepted
---

# 0093 — The server pokes over a versioned WebSocket outside OpenAPI

[ADR-0039](0039-the-server-numbers-synced-changes-per-organisation.md) numbers every synced change per organisation, and the app pulls what is above the number it holds. The app still has to learn that there is something to pull without polling the server; this ADR fixes how the server tells it.

**A bare `ws` socket on the HTTP server's `upgrade`, versioned in its path.** The server answers `GET /api/v1/sync/poke/v1` with a WebSocket, through the `ws` library in `noServer` mode on the `upgrade` event of the HTTP server Nest already listens on. The version is in the path: a socket is one protocol for its whole life, and a server that no longer speaks a version refuses its path. The path, the version, the frame schema, the ping interval, the largest message and the close codes are exported by `@repo/server-contract` (`sync-poke.ts`), so the app and the server read the same constants.

**The bearer travels in the header, and a refusal is an HTTP status before the upgrade.** The app sends its session token as `Authorization: Bearer`, as on every other route; the server resolves the viewer before it upgrades. A wrong path is refused 400, a missing or unknown token 401, a server that has not finished starting or migrating 503 with `Retry-After` ([ADR-0029](0029-the-server-listens-before-it-migrates.md)), an authentication that fails 500. No socket is opened to be closed at once, so the app reads a refusal as it reads any HTTP answer.

**A frame carries only the reached number.** The server sends `{"seq": N}`, the organisation's reached number, once when the socket opens and after each commit that moves it. It carries no row and no `traceparent`: the app answers by pulling, and the pull is the traced, authorised read. On one socket the server never sends a number at or below one it already sent, and it drops a frame for a socket whose buffer is full, since the next frame says everything the dropped one did. What the client sends is ignored; a message over 1 KiB closes the socket.

**Pings find dead sockets and signed-out devices.** Every 30 seconds the server pings each socket and terminates one that did not answer the previous ping. In the same round it checks that each socket's session is still live, and closes the socket of a signed-out device with code 4401, so the app stops listening and asks to sign in again.

**The commit notifies, and a reconnect catches up by reading the counter.** The transaction that applies a mutation calls `pg_notify('verdikt_sync', {organizationId, seq})` after it advances the counter, so the notification leaves only if the change is committed; a refused mutation takes no number and notifies nothing. The server holds one dedicated `pg` client in `LISTEN`, started after migration. When that client fails, the server opens a new one, listens again, then reads `sync_counter` and pokes every organisation with its number, so a notification lost while the client was down is never missed for long.

**One server instance.** `LISTEN/NOTIFY` reaches every socket because every socket is held by the one server process that listens (Redis set aside). Running several instances would need each to listen, which this design already allows, but nothing tests it.

**The channel is outside OpenAPI, so its evolution is a rule, not a check.** [ADR-0030](0030-the-server-contract-is-served-as-openapi-routes.md) serves the contract as OpenAPI routes and `oasdiff` catches a breaking change; OpenAPI does not describe a pushed stream, so this channel is not in the spec and `oasdiff` does not see it. Instead: a field is added to a frame only as optional, so an older app ignores it; any other change, a field removed, renamed or made required, a new meaning for a close code, takes a new path, `/v2`, served next to `/v1` until the compatibility floor ([ADR-0007](0007-the-app-and-the-server-stay-compatible-until-a-floor-says-otherwise.md)) drops the old one. The server announces the channel as the `sync` feature of `compatibility.get`.

Set aside: `@nestjs/platform-ws` and Nest gateways, which replace the HTTP adapter's upgrade handling and add decorators for a channel with one frame and no inbound message; Socket.IO, which brings its own protocol on top of WebSocket; Server-Sent Events, which cannot carry the bearer header from a browser `EventSource` and gain nothing over a socket here; polling the pull alone, which costs a request per app per interval and delays every change by up to that interval.

[ADR-0119](0119-the-app-recovers-its-poke-socket-from-silence-proxies-and-restarts.md) adds that a request on the poke path without its `Upgrade` header answers 426, and that the app terminates a socket silent for 75 s. [ADR-0120](0120-the-server-waits-for-its-database-and-probes-its-listen-client.md) adds that the `LISTEN` client is probed with `select 1` every 30 s.

[ADR-0350](0350-the-pokes-of-a-burst-are-merged.md) replaces "after each commit that moves it" in "A frame carries only the reached number": pokes that follow each other are merged.
