# Self-hosting the Verdikt server

An organization shares one Verdikt server: it holds the accounts of its members, and the desktop app connects to it. The server is a Node service with a Postgres 18 database, run by Docker compose. It sends no email and needs no other service: an admin copies each invitation link and sends it themselves.

## Install

You need a machine with Docker and the compose plugin, and a copy of this repository.

1. Write a `.env` file next to `docker-compose.yml`:

   ```bash
   VERDIKT_PUBLIC_URL=https://verdikt.example.com
   VERDIKT_ORGANIZATION_NAME=Example
   POSTGRES_PASSWORD=<a long random password>
   ```

2. Start the server and its database:

   ```bash
   docker compose up --detach --build --wait
   ```

   `--wait` returns once `GET /ready` answers 200, which is after the database is migrated and the first admin link is written to the logs.

3. Read the first admin link (see below) and, on the computer where Verdikt is installed, open it or paste it under **Set up a new organization** in Settings → Organization. Whoever accepts it becomes the owner of the organization.

With no `.env` at all, `docker compose up` still works, for a try on your own machine: the server answers on `http://localhost:3000`, for an organization named "My organization".

### Settings

The compose file reads these variables from `.env`:

| Variable                                 | What it is                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VERDIKT_PUBLIC_URL`                     | The address members reach the server at, an origin with no path. Every link the server issues starts with it, so it must be the address people can open. It must use `https`, except for `localhost`, `127.0.0.1` and `[::1]`.                                                                                                                                     |
| `VERDIKT_ORGANIZATION_NAME`              | The name members see when they are invited and in Settings.                                                                                                                                                                                                                                                                                                        |
| `VERDIKT_ORGANIZATION_PLUGIN_REPOSITORY` | Empty by default. A GitHub repository, as `owner/name`, laid out as a Claude Code plugin: its `skills/` and `flows/` reach every member. Each member's app clones it with their own git credentials and keeps it up to date; a member who cannot read it does not see it. See [ADR 0162](adr/0162-organisation-skills-and-flows-come-from-a-plugin-repository.md). |
| `PORT`                                   | The port of the machine the server is published on, `3000` by default.                                                                                                                                                                                                                                                                                             |
| `POSTGRES_PASSWORD`                      | The password of the database. Set it before the first start: the database keeps the one it was created with.                                                                                                                                                                                                                                                       |
| `TRUSTED_PROXIES`                        | Empty by default. Behind a reverse proxy, the proxies whose `X-Forwarded-For` the server believes: a number of hops, or a comma-separated list of addresses or ranges. The server limits link and sign-in attempts per address, so without it every member shares one limit.                                                                                       |
| `VERDIKT_CONVERSATIONS_MAX_GB`           | The first limit of members' conversations, in gigabytes: `20` by default, `0` to keep none. It only counts at the first start: after that, an owner or an admin sets it in the app. See [What the server keeps](#what-the-server-keeps).                                                                                                                           |
| `VERDIKT_DISK_ALERT`                     | `on` by default: past 80% of the disk of the server, the app tells the owners, admins and members. `off` leaves the disk out, when something else on it or a monitoring of yours makes that alert useless. See [What the server keeps](#what-the-server-keeps).                                                                                                    |
| `LOG_LEVEL`                              | `info` by default.                                                                                                                                                                                                                                                                                                                                                 |

The database is created with the `C` collation, so that an upgrade of the system's locales never reorders an index. The server warns in its logs when its database sorts otherwise.

To use a Postgres of your own instead of the one the compose file starts, change `DATABASE_URL` in `docker-compose.yml`. It must be a direct connection: a pooler in transaction mode, such as PgBouncer, breaks the lock that keeps two servers from migrating at once.

### Documents

The server keeps the content of the documents members share in files, under `VERDIKT_BLOB_DIR` (`/var/lib/verdikt/blobs` by default). The compose file mounts the `blob-data` volume there. Without a compose file, set `VERDIKT_BLOB_DIR` to an absolute path the server can write to: it checks it when it starts and refuses to become ready otherwise.

The database holds the list of documents and the volume holds their content, so back up the `blob-data` volume together with the database, and restore them together.

### Conversations

The server keeps a copy of each member's conversations with their agents, under `conversations/` in the blob directory. No member can read them, but they are stored as gzip files anyone with the volume can open, and a conversation holds what the agent read and ran, secrets included. Protect and back up this volume with the database.

Each conversation is kept as numbered chunks of at most 1 MiB, one gzip file per chunk, under `conversations/<organization>/<copy>/`: put end to end, the chunks of a copy give the conversation file back. Once a conversation is larger than 256 MiB, nothing more of it is sent: the server keeps only the chunks sent before it grew past that size. Once the limit of the conversations is reached, the server removes the oldest chunks, files included, to make room for the new ones; it refuses a chunk only when its disk is full.

### What the server keeps

An owner or an admin sets what the server keeps of the conversations, documents, comments, frictions, skill uses and load history, in the app, on the **Storage** tab of **Insights**: whether to keep them, for how long, and up to what size. The app shows how much a change deletes and asks before it applies it. What the server deletes is gone for every member: only a backup brings it back.

At its first start, the server keeps everything without limit, except the conversations, which `VERDIKT_CONVERSATIONS_MAX_GB` limits (default `20`; `0` keeps none). Changing the variable later changes nothing. As long as nobody has set the limit in the app, the server deletes nothing at a start, even above it: it only makes room for what arrives.

Once a kind of data reaches 80% of its limit, or the disk of the server 80% of its size, the app tells every owner and admin once, and shows every member that the organization is running out of storage until it goes back below.

### Frictions

The agents a member runs on a task of the organization can report a friction: one sentence about what slowed them down in a repository, a tool, a doc or a convention. The server keeps each one in the `friction` table, with the member, the task, the session, the repository's name and remote, the model, the Claude Code version, when it was reported and when the server received it. A device sends at most 100 at a time, a sentence holds at most 1,000 characters, a friction sent again is kept once. The server keeps them all unless [a limit is set in the app](#what-the-server-keeps): on the device, a session reports at most 20 frictions an hour, and the friction log stops growing at 32 MiB.

A device sends the frictions of the organization's tasks as soon as the server is in reach and its member signed in, and keeps those of a member's tasks made outside an organization to itself. A device that was offline sends what it kept once it reaches the server again.

An owner or an admin of the organization reads them in the app, on the **Insights** page of the organization menu; a member cannot. They are also in the database, for instance the last hundred:

```bash
docker compose exec postgres psql -U verdikt verdikt -c \
  "select reported_at, repo_name, sentence from friction order by reported_at desc limit 100"
```

## The first admin link

The server writes its logs as JSON lines, one object per line, with the text in `msg`. After its first start, it writes one line that carries the first admin link:

```text
{"level":"info","time":"<time>","service":"server","msg":"Open this link to create the first admin account. It works once, until <date>: https://verdikt.example.com/invite/<token>"}
```

Find it with:

```bash
docker compose logs --no-log-prefix server | grep "Open this link"
```

Open it on the computer where Verdikt is installed, or paste it under **Set up a new organization** in Settings → Organization: both lead to the same screen, where you create the owner's account.

The link works once and for 24 hours, and makes whoever accepts it the owner. A restart does not write a new one while it is valid: the logs say a link is waiting, and how to issue another one. Once it has expired, the next restart revokes it and writes a new one.

If the link was lost, or to cancel one that is still valid, issue a new one. The previous one stops working:

```bash
docker compose exec server node dist/cli.js first-admin-link
```

The command writes the new link alone on its standard output. It refuses, with exit code 1, while the database still has migrations to apply, and once the organization has an owner: from then on, admins invite the other members from the app.

## Behind a reverse proxy

The app learns that its organization moved through one WebSocket per signed-in Mac, at `/api/v1/sync/poke/v1`. A proxy in front of the server must pass it through:

- **Forward the upgrade.** The proxy sends the request's `Upgrade` and `Connection` headers on to the server. A proxy that drops them turns the socket into a plain request: the server answers it `426 Upgrade Required` and logs a warning that names the proxy, the app logs one too, and the other members' changes reach this Mac only when it next syncs on its own, such as when it comes to the front.
- **Keep an idle socket open for more than 75 seconds.** The server pings each socket every 30 seconds, and the app drops one that heard nothing for 75. A proxy that closes a quiet connection sooner makes every Mac open its socket again and again.
- **Forward the `Authorization` header** unchanged, as for every other route.
- **Accept a request body of up to 100 MiB.** The app sends each shared document in one request, and the server takes up to 100 MiB of it. nginx refuses anything over 1 MiB by default: set `client_max_body_size 100m;`, or a document over that size never reaches the server.

With nginx, for instance:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
    client_max_body_size 100m;
}
```

where `$connection_upgrade` comes from a `map $http_upgrade $connection_upgrade { default upgrade; '' close; }` in the `http` block. Caddy's `reverse_proxy` and Traefik pass WebSocket upgrades without extra settings. Set `TRUSTED_PROXIES` too, so the server reads the members' addresses from `X-Forwarded-For`.

## Links in your proxy's logs

An invitation or a reset link carries its token in its path: `https://verdikt.example.com/invite/<token>`. The server masks these tokens in its own logs, but a reverse proxy in front of it logs the path as it came. Keep those logs private, or configure the proxy to leave the paths of `/invite/` and `/reset/` out of them. A link works once, so a token in a log is of no use once the link was accepted.

## Health

| Route         | What it says                                                                                                                                                                                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health` | The server is alive. It always answers 200, as soon as the port is open, with `migrations` (`pending` or `up`) and `firstAdmin` (`awaited` while nobody has accepted the first admin link, `claimed` after, `null` while that cannot be read). Use it to watch the process. |
| `GET /ready`  | The server is usable: 200 once it has migrated, started and reached its database, 503 with `Retry-After` otherwise. The image's `HEALTHCHECK` asks it, and a load balancer should too.                                                                                      |

While the server migrates, it keeps answering: `/health`, `/ready` and the app's compatibility check respond, and every other call answers `503` with the code `SERVER.MIGRATING` and a `Retry-After` header that says when to try again.

## Update

From the directory of the repository:

```bash
git pull
docker compose up --detach --build --wait
```

The new server opens its port, then applies its migrations before it serves anything that reads the database. Migrations only move forward, and an older server refuses a database a newer one has migrated: if you may want to go back, take a backup before the update, for instance with `docker compose exec postgres pg_dump -U verdikt verdikt > verdikt.sql`. While the database cannot be reached, the server stays up and not ready, and tries again every few seconds, up to every thirty. If a migration fails, the server stops with exit code 1, the compose file restarts it, and the cause is in `docker compose logs server`.

## Which app works with which server

Members update their app when they choose, and you update the server when you choose, so any app can meet any server. They stay compatible this way:

- **The server's interface only grows.** A new server adds procedures and optional fields; it never takes away what an app released in the six months before it uses.
- **A feature the server lacks says so where it is used.** An app newer than the server shows "the server must be updated" on that one feature, and everything else keeps working.
- **A real break raises a floor.** Each side has a protocol number. The first thing the app does is ask the server its version, its protocol, the oldest app protocol it accepts and the features it has (`GET /api/v1/compatibility`, which never changes and answers even while the server migrates). When one side is below the other's floor, sharing pauses: a banner on every screen of the app names the version to install, either update Verdikt or update the server, until the versions match, and everything that does not need the server keeps working on the member's Mac.

When the app tells your members that the server needs an update, follow [Update](#update).
