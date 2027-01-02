# Self-hosting the Verdikt server

An organization shares one Verdikt server: it holds the accounts of its members, and the desktop app connects to it. The server is a Node service with a Postgres 18 database, run by Docker compose. It sends no email: an admin copies each invitation link and sends it themselves. It needs no other service, unless you choose to keep its [blobs](#blob-store) in a bucket, on Cloudflare R2, another S3-compatible provider or Google Cloud Storage.

## Install

You need a machine with Docker and the compose plugin, and a copy of this repository. To run the server on Google Cloud instead, follow [Self-hosting on Google Cloud](self-hosting-gcp.md).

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

| Variable                       | What it is                                                                                                                                                                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VERDIKT_PUBLIC_URL`           | The address members reach the server at, an origin with no path. Every link the server issues starts with it, so it must be the address people can open. It must use `https`, except for `localhost`, `127.0.0.1` and `[::1]`.                                               |
| `VERDIKT_ORGANIZATION_NAME`    | The name members see when they are invited and in Settings.                                                                                                                                                                                                                  |
| `PORT`                         | The port of the machine the server is published on, `3000` by default.                                                                                                                                                                                                       |
| `BIND_ADDRESS`                 | Empty by default: the port is published on every address of the machine. Behind a reverse proxy on the same machine, `127.0.0.1`, so that only the proxy reaches the server.                                                                                                 |
| `POSTGRES_PASSWORD`            | The password of the database. Set it before the first start: the database keeps the one it was created with.                                                                                                                                                                 |
| `TRUSTED_PROXIES`              | Empty by default. Behind a reverse proxy, the proxies whose `X-Forwarded-For` the server believes: a number of hops, or a comma-separated list of addresses or ranges. The server limits link and sign-in attempts per address, so without it every member shares one limit. |
| `VERDIKT_BLOB_STORE`           | Where the server keeps the documents and the conversations: `disk` by default, `s3` for a Cloudflare R2 bucket or any S3-compatible one, or `gcs` for a Google Cloud Storage bucket. See [Blob store](#blob-store).                                                          |
| `VERDIKT_GCS_BUCKET`           | Empty by default. The name of the bucket, set with `VERDIKT_BLOB_STORE=gcs` and only then.                                                                                                                                                                                   |
| `VERDIKT_S3_ENDPOINT`          | Empty by default. The address of the S3 API, with no path. This setting and the four below are set with `VERDIKT_BLOB_STORE=s3` and only then. See [In a bucket, on Cloudflare R2](#in-a-bucket-on-cloudflare-r2).                                                           |
| `VERDIKT_S3_BUCKET`            | Empty by default. The name of the bucket.                                                                                                                                                                                                                                    |
| `VERDIKT_S3_ACCESS_KEY_ID`     | Empty by default. The access key ID of a token that reads and writes the bucket.                                                                                                                                                                                             |
| `VERDIKT_S3_SECRET_ACCESS_KEY` | Empty by default. The secret access key of that token.                                                                                                                                                                                                                       |
| `VERDIKT_S3_REGION`            | `auto` when empty, the region of every R2 bucket.                                                                                                                                                                                                                            |
| `VERDIKT_CONVERSATIONS_MAX_GB` | The first limit of members' conversations, in gigabytes: `20` by default, `0` to keep none. It only counts at the first start: after that, an owner or an admin sets it in the app. See [What the server keeps](#what-the-server-keeps).                                     |
| `VERDIKT_DISK_ALERT`           | `on` by default: past 80% of the disk of the server, the app tells the owners, admins and members. `off` leaves the disk out, when something else on it or a monitoring of yours makes that alert useless. See [What the server keeps](#what-the-server-keeps).              |
| `VERDIKT_UPDATES`              | `none` by default. `compose` lets an owner or an admin update the server from the app: see [Update from the app](#update-from-the-app).                                                                                                                                      |
| `VERDIKT_UPDATER_SECRET`       | The secret the server and the updater share, 32 characters or more, with `VERDIKT_UPDATES=compose`.                                                                                                                                                                          |
| `LOG_LEVEL`                    | `info` by default.                                                                                                                                                                                                                                                           |

The database is created with the `C` collation, so that an upgrade of the system's locales never reorders an index. The server warns in its logs when its database sorts otherwise.

To use a Postgres of your own instead of the one the compose file starts, change `DATABASE_URL` in `docker-compose.yml`. It must be a direct connection: a pooler in transaction mode, such as PgBouncer, breaks the lock that keeps two servers from migrating at once.

### Blob store

The database holds the list of documents and of conversations. Their content goes to the **blob store**, which is the server's disk, a Google Cloud Storage bucket, or an S3-compatible bucket such as Cloudflare R2. Everything else stays in the database: accounts, tasks, the names and versions of the documents. Keep the disk when one machine runs the server. Choose a bucket when the files must not live on that machine, when the server's disk is lost when it stops, or when several instances share one database, as on Cloud Run: a document shared through one instance is then read through any other. With several instances, the limits on sign-in and link attempts are still counted by each instance on its own ([#117](https://github.com/verdikt-sh/verdikt/issues/117)).

**A bucket has no disk to fill.** With `gcs` or `s3`, the server knows of no free space: `VERDIKT_DISK_ALERT` has nothing to watch, so no alert about a full disk ever opens, and only the limits an admin sets in the app bound what is kept. Watch the size and the bill of the bucket at its provider.

**Changing the blob store moves nothing.** The server looks for every blob in the one that is set, so the documents and conversations kept in the other one can no longer be read until you set it back, or [copy them over](#move-the-blobs-to-another-blob-store) first.

The server writes to its blob store each time it starts, to check that it can. When it cannot, it never becomes ready: it logs the reason and stops with exit code 1.

#### On the server's disk

This is the default, with nothing to set. The compose file mounts the `blob-data` volume on `/var/lib/verdikt/blobs`, where the server writes.

Without the compose file, set the folder to an absolute path the server can write to:

```bash
VERDIKT_BLOB_DIR=/var/lib/verdikt/blobs
```

#### In a bucket, on Cloudflare R2

1. In the Cloudflare dashboard, create an R2 bucket for Verdikt alone, and leave its public access off: it holds what your members wrote and what their agents read. Set no [bucket lock](https://developers.cloudflare.com/r2/buckets/bucket-locks/), which would refuse the deletions the server makes, and no [lifecycle rule](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) that deletes objects, which would remove blobs the database still names.
2. Create an [R2 API token](https://developers.cloudflare.com/r2/api/tokens/) with the permission **Object Read & Write**, limited to this bucket. Keep its **Access Key ID** and its **Secret Access Key**, which Cloudflare shows once.
3. Add these lines to `.env`, then let only your account read the file, with `chmod 600 .env`:

   ```bash
   VERDIKT_BLOB_STORE=s3
   VERDIKT_S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
   VERDIKT_S3_BUCKET=<the name of the bucket>
   VERDIKT_S3_ACCESS_KEY_ID=<access key id>
   VERDIKT_S3_SECRET_ACCESS_KEY=<secret access key>
   ```

   A bucket created in a jurisdiction has [an endpoint of its own](https://developers.cloudflare.com/r2/reference/data-location/), such as `https://<account id>.eu.r2.cloudflarestorage.com` for the EU. Leave out the name of the bucket when the address you copy ends with it.

4. Start the server: `docker compose up --detach --wait`.

To change the key, create the new token first, put it in `.env`, run `docker compose up --detach --wait` again, then revoke the old one.

A blob is sent in one request, which must end within 8 seconds: a document of 25 MiB needs about 26 Mbit/s from the server to the bucket, and one of 100 MiB about 105 Mbit/s.

#### In another S3-compatible bucket

The same settings are for any provider that speaks the S3 API, takes the bucket in the path of the address and honours `If-None-Match: *` on `PutObject`. Verdikt is tested against [Versity Gateway](https://github.com/versity/versitygw), not against each provider. Set `VERDIKT_S3_REGION` to the provider's region, such as `eu-west-3`. The key needs the right to read, write, list and delete objects. The endpoint uses `https`, except on `localhost`, `127.0.0.1` and `[::1]`.

#### In a bucket, on Google Cloud

The server uses the service account it runs as, so there is no key to create or give.

1. Create a bucket for Verdikt alone, with [uniform access](https://docs.cloud.google.com/storage/docs/uniform-bucket-level-access) and [public access prevented](https://docs.cloud.google.com/storage/docs/public-access-prevention): it holds what your members wrote and what their agents read. Set no [retention policy](https://docs.cloud.google.com/storage/docs/bucket-lock), which would refuse the deletion of the object the server writes to check the bucket.

   ```bash
   gcloud storage buckets create gs://<bucket> --location=<region> --uniform-bucket-level-access --public-access-prevention
   ```

2. Choose the service account the server runs as. On Cloud Run, it is [the service's identity](https://docs.cloud.google.com/run/docs/securing/service-identity), set with `--service-account`. A Compute Engine machine also needs the `cloud-platform` [access scope](https://docs.cloud.google.com/compute/docs/access/service-accounts#accesscopesiam): with the default scopes it can only read from Cloud Storage, whatever the role.
3. Give that account the role `roles/storage.objectUser` [on the bucket](https://docs.cloud.google.com/storage/docs/access-control/iam-roles). It needs nothing on the project.

   ```bash
   gcloud storage buckets add-iam-policy-binding gs://<bucket> --member=serviceAccount:<account> --role=roles/storage.objectUser
   ```

4. Set on the server:

   ```bash
   VERDIKT_BLOB_STORE=gcs
   VERDIKT_GCS_BUCKET=<the name of the bucket>
   ```

   On Cloud Run, give them to the service when you deploy it, next to its other settings, since `--set-env-vars` replaces them all:

   ```bash
   gcloud run deploy <service> --service-account=<account> --set-env-vars VERDIKT_BLOB_STORE=gcs,VERDIKT_GCS_BUCKET=<bucket>
   ```

#### In a bucket, from elsewhere

A server outside Google Cloud needs a key file of a service account. Create the bucket and give the account its role as above, then create [a key](https://docs.cloud.google.com/iam/docs/keys-create-delete) of that account:

```bash
gcloud iam service-accounts keys create <file> --iam-account=<account>
```

1. Put the key file on the machine, outside this repository, where the server can read it: in the container, the server runs as user `1000`.
2. Add the two settings to `.env`:

   ```bash
   VERDIKT_BLOB_STORE=gcs
   VERDIKT_GCS_BUCKET=<the name of the bucket>
   ```

3. Give the file to the container, in a `docker-compose.override.yml` next to `docker-compose.yml`, which Docker compose reads on its own:

   ```yaml
   services:
     server:
       environment:
         GOOGLE_APPLICATION_CREDENTIALS: /run/secrets/google-key.json
       volumes:
         - /etc/verdikt/google-key.json:/run/secrets/google-key.json:ro
   ```

4. Start the server again: `docker compose up --detach --wait`.

Without the compose file, set `GOOGLE_APPLICATION_CREDENTIALS` to the absolute path of the key file.

#### When the server refuses its bucket

Read the cause in the logs. For any blob store:

| The log says                                      | What to do                                                                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `VERDIKT_BLOB_STORE is …, which is no blob store` | Set it to one of the values listed below that line.                                                                                        |
| `The settings of the blob store … are not right`  | Each line below it names a setting and what it wants.                                                                                      |
| `The server would not use …`                      | Settings of a bucket are set but the blob store is another one: set `VERDIKT_BLOB_STORE` to the value named, or unset them.                |
| `no answer from the bucket within 8000 ms`        | The server cannot reach the provider: check its network and its firewall. When the bucket did answer first, `before that` gives its error. |

For an S3-compatible bucket:

| The log says                                                    | What to do                                                                                                           |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `404 NoSuchBucket`                                              | Check the bucket's name, and the endpoint: an R2 bucket in a jurisdiction has its own.                               |
| `InvalidAccessKeyId`, `SignatureDoesNotMatch` or `Unauthorized` | Use the access key ID and the secret access key of the token, not the token's own value.                             |
| `403 AccessDenied`                                              | Give the token **Object Read & Write** on this bucket.                                                               |
| `RequestTimeTooSkewed`                                          | Set the clock of the machine.                                                                                        |
| `ObjectLockedByBucketPolicy`                                    | Remove the lock of the bucket.                                                                                       |
| `Check the endpoint and the region`                             | The bucket answers at another address, or is in another region: check `VERDIKT_S3_ENDPOINT` and `VERDIKT_S3_REGION`. |
| `fetch failed`                                                  | Nothing answers at `VERDIKT_S3_ENDPOINT`: the end of the line says why, such as a name that does not exist.          |

For a Google Cloud Storage bucket:

| The log says                                                  | What to do                                                                                                                                     |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `Unable to read the credential file`                          | No key file can be read at `GOOGLE_APPLICATION_CREDENTIALS`: check the path, seen from inside the container, and that user `1000` can read it. |
| `the key file is damaged`, or `DECODER routines::unsupported` | The key file is not whole: create a new key.                                                                                                   |
| `no access token: invalid_grant`                              | Google refuses the key, which was revoked or damaged, or whose account is gone: create a new key. Check the clock of the machine too.          |
| `no access token: Could not load the default credentials`     | The server has no account: run it as a service account, or give it a key file.                                                                 |
| `no access token`, then `timeout`                             | Google gave the server no access token in time: check its network and its firewall.                                                            |
| `404 The specified bucket does not exist.`                    | Check the bucket's name.                                                                                                                       |
| `403`, then Google's own explanation                          | Give the account `roles/storage.objectUser` on the bucket. On a Compute Engine machine, give it the `cloud-platform` access scope too.         |

#### Move the blobs to another blob store

`copy-blobs` copies every blob of one blob store into another, then says how many it copied, skipped and could not copy. It needs no database, and leaves the first blob store as it was, for you to remove once the server runs on the second one.

```bash
node dist/cli.js copy-blobs --from disk:/var/lib/verdikt/blobs --to gcs:<bucket>
```

Each blob store is written `disk:<folder>`, with an absolute path, `gcs:<bucket>` or `s3:<bucket>`. A Google bucket is reached with the account of the machine or the key file named by `GOOGLE_APPLICATION_CREDENTIALS`, as for the server, and needs `roles/storage.objectUser`. An S3 one is reached with the other `VERDIKT_S3_*` settings of the command's environment, whatever `VERDIKT_BLOB_STORE` says; between two providers, use a tool such as `rclone`. A folder or a bucket that does not exist stops the command before it copies anything.

- **It checks each copy.** It reads every blob back from the second blob store and compares its SHA-256 with the first one's. A blob that fails is named on stderr with the reason, and the command ends with exit code 1.
- **It picks up where it stopped.** A blob the second blob store already holds is skipped, so run it again after a failure, or to copy what members wrote since the last run.
- **It deletes nothing.** A blob the server deleted from the first blob store after an earlier run, as its storage settings ask, stays in the second one.
- **Run it one last time with the server stopped**, just before you start it on the second blob store: a blob written while the copy runs goes to the first one.

To move the server of the compose file from its disk to an S3 bucket, put the `VERDIKT_S3_*` settings and `VERDIKT_BLOB_STORE=s3` in `.env` without starting the server again, then:

```bash
docker compose stop server
docker compose run --rm --no-deps server \
  node dist/cli.js copy-blobs --from disk:/var/lib/verdikt/blobs --to s3:<bucket>
docker compose up --detach --wait
```

`docker compose run` gives the command the volume and the settings of `.env`. Start the server only once the copy ends with `0 failed`; otherwise run it again. To go back, stop the server, copy the other way round while `.env` still holds the keys, then set `VERDIKT_BLOB_STORE` back and unset the S3 settings.

To copy the `blob-data` volume to a Google Cloud Storage bucket, run the command from the server's image, with the volume read-only:

```bash
docker run --rm --volume verdikt_blob-data:/var/lib/verdikt/blobs:ro \
  --volume "$HOME/.config/gcloud/application_default_credentials.json:/run/secrets/google.json:ro" \
  --env GOOGLE_APPLICATION_CREDENTIALS=/run/secrets/google.json \
  ghcr.io/verdikt-sh/verdikt-server:<version> \
  node dist/cli.js copy-blobs --from disk:/var/lib/verdikt/blobs --to gcs:<bucket>
```

`gcloud auth application-default login` writes that credentials file for your own Google account, which then needs `roles/storage.objectUser` on the bucket. The volume's name starts with the compose project's, `docker volume ls` lists it. In the container the command runs as user `1000`, who must be able to read the credentials file.

#### Back up and restore

The database names the blobs and the blob store holds them, so one is of no use without the other. Back up the **database first, the blob store right after**: a blob is kept before the database names it, so every blob the saved database names is then in the copy.

- **On disk**: back up the `blob-data` volume.
- **In an S3-compatible bucket**: copy it to a second bucket, at another provider if you can, with a tool such as [`rclone sync`](https://rclone.org/s3/).
- **In a Google Cloud Storage bucket**: copy it to a second bucket. Google advises this command under 1 TB:

  ```bash
  gcloud storage rsync gs://<bucket> gs://<backup bucket> --recursive
  ```

Restore both together, from the same backup, with the server **stopped**: stop it, restore the blob store, then the database, and start it again. For a bucket, run the same command the other way round. Starting the server is what lets each app see that it went back in time, so never replace the database under a running server. With the compose file, and a database saved with `docker compose exec -T postgres pg_dump --username verdikt --format custom verdikt > verdikt.dump`:

```bash
docker compose stop server
# Restore the blob store here: the blob-data volume, or the bucket.
docker compose exec -T postgres dropdb --username verdikt --force verdikt
docker compose exec -T postgres createdb --username verdikt verdikt
docker compose exec -T postgres pg_restore --username verdikt --dbname verdikt < verdikt.dump
docker compose up --detach --wait
```

You have nothing else to do. Each app that had seen more than the restored server holds sends its work again by itself, the next time it reaches the server, even weeks later, and tells its member that the server was restored. The server logs a line when an app tells it so.

- **What comes back**: the tasks, documents, comments, resolved threads, automations and deletions each member's device still holds in the organization. A colleague sees them once their author's app was opened again.
- **What a restore does not undo**: work members wrote since the backup returns. To be rid of it, archive the task, or delete the document or the comment, in the app.
- **What a member has to move back by hand**: the work of a member who disconnected from the organization, even if they connected again since. Disconnect moves their tasks to Personal, and nothing in Personal is ever sent by itself. The app does not say so: ask that member to move their tasks to the organization again.
- **What stays lost**: members invited, roles and settings changed since the backup, conversations that had ended, frictions, skill uses and load history sent since the backup, a colleague's thread reopened since the backup, and work no device of its author holds any more.
- **Who signs in again**: a member who signed in since the backup. A member who joined since then needs a new invitation, and removes the organization from their device first.
- **What the server deletes meanwhile**: nothing, for 7 days. The restored database may hold an older setting than the one an admin chose since, so the server waits before it applies any, and the **Storage** tab says until when: check [what the server keeps](#what-the-server-keeps) there. A server whose database and blob store were both restored learns of it from the first app that reaches it, so open one soon.
- **Which versions**: an older app never sends its work again by itself, so ask members to update it. An older server is noticed by a recent app in most cases, not all.

On Google Cloud, keep [soft delete](https://docs.cloud.google.com/storage/docs/soft-delete) on as well: by default Google keeps a deleted object for 7 days, and up to 90. It brings back an object deleted by mistake, and does not replace the copy. [Object versioning](https://docs.cloud.google.com/storage/docs/object-versioning) does the same job without an end date, and grows until a lifecycle rule deletes the old versions:

```bash
gcloud storage buckets update gs://<bucket> --versioning
```

### Documents

The server keeps the content of the documents members share in its [blob store](#blob-store), and their list in the database. The content a document had before it was changed or deleted stays there for 7 days more, then the server erases it. No app shows it, and the sizes the app shows leave it out: it is there so that a database restored from a backup of the last 7 days still finds its documents.

### Conversations

The server keeps a copy of each member's conversations with their agents, under `conversations/` in its [blob store](#blob-store). A member can read back their own from the app, and nobody else can, an owner or an admin included; but they are stored as gzip files anyone with the volume or the bucket can open, and a conversation holds what the agent read and ran, secrets included. Protect and back up the blob store with the database.

Each conversation is kept as numbered chunks of at most 1 MiB, one gzip file per chunk, under `conversations/<organization>/<copy>/`: put end to end, the chunks of a copy give the conversation file back. Once a conversation is larger than 256 MiB, nothing more of it is sent: the server keeps only the chunks sent before it grew past that size. Once the limit of the conversations is reached, the server removes the oldest chunks, files included, down to 1% below the limit, to make room for the new ones, unless the organization chose to stop there; it refuses a chunk only when its disk is full, or while chunks arrive faster than it can remove the oldest, and the app sends it again later.

A member can have the server delete its copies of their own conversations of one task, chunks, files and rows, through `POST /api/v1/conversations/delete`; no version of the app asks for it yet. The deletion does not reach your backups: they hold those conversations until they expire, and restoring one brings them back. Nor does it reach what a bucket keeps of deleted objects, with soft delete or object versioning on: set how long it does so accordingly.

### Automations

The server keeps a private copy of each member's automations, so that they come back on another computer: the name, the flow, the repository, the launch text, the inputs and the schedule. Only their owner receives them through the app. An input the flow declares secret goes up as a name, never as a value, and the history of the runs stays on the member's computer. A removed automation stays in the database with the date of its removal.

### What the server keeps

An owner or an admin sets what the server keeps of the conversations, documents, comments, frictions, skill uses and load history, in the app, in **Settings** > **Server storage**, where every member reads them: whether to keep them, for how long, for how long after their task was archived, up to what size, and whether the server then deletes the oldest or stops there. They can also set one limit for the whole organization. The **Storage** tab of **Insights** shows how much the server holds. The server also measures the costs, tasks, automations and members, which it always keeps and which count in that limit. When what is always kept, with the kinds that stop, fills that limit alone, deleting the rest would not be enough: the server then deletes nothing, and the apps stop sending until the limit is raised or a policy changes.

A change that may delete more waits 7 days, during which an owner or an admin can undo it, whatever the version of the app that made it. A change that keeps more applies at once. What the server then deletes is gone for every member: only a backup brings it back. Space is not freed before those 7 days, so give a disk that is almost full more room, or [move the blobs](#move-the-blobs-to-another-blob-store).

The comments can only delete their oldest. Where another kind stops once full, the server deletes nothing for its size: it tells the apps, which hold what they would send until there is room. Under a limit for the whole organization, it does so from 95% of that limit, so that it does not take the room the other kinds were emptied to make. An app too old to know this goes on sending, and the server keeps it. The size is read once an hour, so a limit can be exceeded in between. The conversations can pass theirs by about 1% while the server removes the oldest.

At its first start, the server keeps everything without limit, except the conversations, which `VERDIKT_CONVERSATIONS_MAX_GB` limits (default `20`; `0` keeps none). Changing the variable later changes nothing. As long as nobody has set the limit in the app, the server deletes nothing at a start, even above it: it only makes room for what arrives.

A server that is updated deletes nothing more than before, until someone changes a setting. It writes a few bytes under `restore-marks/` in its blob store, at each start and each day, to notice that its database was restored: leave them there.

Once a kind of data reaches 80% of its limit, the organization 80% of its own, or the disk of the server 80% of its size, the app tells every owner and admin once, and shows every member that the organization is running out of storage until it goes back below.

### What the members send

An owner or an admin decides, for each kind of data the apps send, whether it is required, left to each member, or never sent. A server nobody configured receives everything but the load of the members' computers. That one stays the choice of its member: an organization can forbid it, not require it.

The apps apply the rules, and the server refuses nothing because of them: an app too old to know them goes on as before. The apps also tell the server what they send, so an owner or an admin can see which members do not send a kind, and for which it is not known, as with an older app.

### Frictions

The agents a member runs on a task of the organization can report a friction: one sentence about what slowed them down in a repository, a tool, a doc or a convention. The server keeps each one in the `friction` table, with the member, the task, the session, the repository's name and remote, the model, the agent and its version, when it was reported and when the server received it. A device sends at most 100 at a time, a sentence holds at most 1,000 characters, a friction sent again is kept once. The server keeps them all unless [a limit is set in the app](#what-the-server-keeps): on the device, a session reports at most 20 frictions an hour, and the friction log stops growing at 32 MiB.

A device sends the frictions of the organization's tasks as soon as the server is in reach and its member signed in, and keeps those of a member's tasks made outside an organization to itself. A device that was offline sends what it kept once it reaches the server again.

An owner or an admin of the organization reads them in the app, on the **Insights** page of the sidebar; a member cannot. They are also in the database, for instance the last hundred:

```bash
docker compose exec postgres psql -U verdikt verdikt -c \
  "select reported_at, repo_name, sentence from friction order by reported_at desc limit 100"
```

### Costs

The apps send what the work of the agents cost on the tasks of the organization: for each quarter of an hour of a session, the task, the step and flow, the skill, the agent and model, the tokens, and the cost at public prices, which is an estimate and not a bill. They also send the title of each session, and what could not be counted. The server keeps this in the `member_cost_slot` and `member_cost_session` tables, with the member it comes from; it holds nothing of what the conversations say, and never the name of a personal flow or skill, only that it is personal.

An owner or an admin can read the costs of everyone, titles of the sessions included; a member only their own. The server always keeps the costs: [what the server keeps](#what-the-server-keeps) does not limit them. A member can have it delete theirs for given tasks, through `POST /api/v1/costs/forget`; `member_cost_forgotten` then keeps the ids of the task and the member, so that the other devices delete them too. The deletion does not reach your backups.

No version of the app sends costs yet.

## The first admin link

The server writes its logs as JSON lines, one object per line, with the text in `msg`, its level in `level` and the same level in `severity`, the field Google Cloud Logging reads. After its first start, it writes one line that carries the first admin link:

```text
{"level":"info","severity":"INFO","time":"<time>","service":"server","msg":"Open this link to create the first admin account. It works once, until <date>: https://verdikt.example.com/invite/<token>"}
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

where `$connection_upgrade` comes from a `map $http_upgrade $connection_upgrade { default upgrade; '' close; }` in the `http` block. Caddy's `reverse_proxy` and Traefik pass WebSocket upgrades without extra settings.

Two settings go with the proxy, in `.env`:

- **`BIND_ADDRESS=127.0.0.1`**, when the proxy runs on the same machine. Docker publishes port 3000 past firewalls such as `ufw`: left on every address, the server answers in plain HTTP to whoever reaches the machine, and a client that sends its own `X-Forwarded-For` there chooses the address the server limits it by.
- **`TRUSTED_PROXIES`**, so the server reads the members' addresses from `X-Forwarded-For`: `1` behind one proxy such as the nginx above. Left empty, every member shares one limit of sign-in and link attempts, and the server logs a warning at the first request that comes through a proxy, with the number of addresses its `X-Forwarded-For` held.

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

When `VERDIKT_SERVER_IMAGE` names the published image ([Update from the app](#update-from-the-app)), never use `--build`, which would replace it by one built from the source. Pull the new version instead:

```bash
git pull
docker pull ghcr.io/verdikt-sh/verdikt-server:<version>
docker tag ghcr.io/verdikt-sh/verdikt-server:<version> verdikt-server:installed
docker compose up --detach --wait
```

The new server opens its port, then applies its migrations before it serves anything that reads the database. Migrations only move forward, and an older server refuses a database a newer one has migrated: if you may want to go back, take a backup before the update, for instance with `docker compose exec postgres pg_dump -U verdikt verdikt > verdikt.sql`. While the database cannot be reached, the server stays up and not ready, and tries again every few seconds, up to every thirty. If a migration fails, the server stops with exit code 1, the compose file restarts it, and the cause is in `docker compose logs server`.

### Update from the app

When a newer stable release is published, the app tells the owners and the admins of the organization, never the members, and never of a beta. **Update server** says from which version to which, what the releases in between break, and which command takes a backup first. By default it then shows the commands to run by hand. To let the button run the update itself:

1. Run the published image rather than one built from the source, under a name of this machine's own, `verdikt-server:installed`:

   ```bash
   docker pull ghcr.io/verdikt-sh/verdikt-server:<version>
   docker tag ghcr.io/verdikt-sh/verdikt-server:<version> verdikt-server:installed
   ```

   Take the version you run or a later one. An update moves that name to the version it installs, so a later `docker compose up` keeps it.

2. Add to `.env`, with the output of `openssl rand -hex 32` as the secret:

   ```bash
   COMPOSE_PROFILES=updates
   VERDIKT_SERVER_IMAGE=verdikt-server:installed
   VERDIKT_UPDATES=compose
   VERDIKT_UPDATER_SECRET=<the secret>
   ```

3. Start it, without `--build` from now on: `docker compose up --detach --wait`.

**The rights it gives.** The compose file starts a second container, `updater`, which holds the Docker socket of the machine. The Docker socket is root on the machine: whoever takes over that container holds the machine. So the server never has it, and the updater:

- is reached only by the server, on a private network of theirs with no way out, and only with the secret;
- takes a version, never an image or an address, and refuses one that is not a plain release above the version that runs;
- pulls only `ghcr.io/verdikt-sh/verdikt-server`, and replaces only the `server` container of this compose project.

Leave it off if that is more than you want to give: the app then shows the commands.

**What happens.** The server asks GitHub whether the release is still published, and refuses one that was deleted or made a draft again, or that it could not check, so it needs to reach `github.com`. The updater resolves the version to the digest of its image, then pulls that digest while the server keeps serving, stops the server, and starts the new version with the same settings, volumes and networks. Members meet a server that does not answer for a few seconds, then one that migrates. If the new version crashes, the updater puts the old one back. If the new version had already migrated the database, the old one refuses it: restore the backup ([Back up and restore](#back-up-and-restore)). `docker compose logs server updater` says who asked, which digest was installed, and how it ended.

An update replaces the server, not the updater, which keeps the version it was started with. `docker compose up --detach --wait` brings it up to date, and so does it after you change `docker-compose.yml` with `git pull`.

## Which app works with which server

Members update their app when they choose, and you update the server when you choose, so any app can meet any server. They stay compatible this way:

- **The server's interface only grows.** A new server adds procedures and optional fields; it never takes away what an app released in the six months before it uses.
- **A feature the server lacks says so where it is used.** An app newer than the server shows "the server must be updated" on that one feature, and everything else keeps working.
- **A real break raises a floor.** Each side has a protocol number. The first thing the app does is ask the server its version, its protocol, the oldest app protocol it accepts and the features it has (`GET /api/v1/compatibility`, which never changes and answers even while the server migrates). When one side is below the other's floor, sharing pauses: a banner on every screen of the app names the version to install, either update Verdikt or update the server, until the versions match, and everything that does not need the server keeps working on the member's Mac.

When the app tells your members that the server needs an update, follow [Update](#update). The banner also opens **Update server** for an owner or an admin: one click when the server updates itself, which it still does while sharing is paused, and the commands to run otherwise.
