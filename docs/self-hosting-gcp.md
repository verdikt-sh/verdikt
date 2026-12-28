# Self-hosting the Verdikt server on Google Cloud

[Self-hosting](self-hosting.md) runs the server with Docker compose on one machine. This guide runs it on Google Cloud instead, with nothing to patch or back up by hand:

```text
Mac (Verdikt) ──HTTPS + WebSocket──▶ https://verdikt.example.com
                                      │
                         global external Application Load Balancer
                         (Google-managed certificate, serverless NEG)
                                      │
                         Cloud Run service verdikt-server, one instance
                         image ghcr.io/verdikt-sh/verdikt-server:<version>
                          │                                   │
                          ▼ Cloud SQL socket                  ▼ its service account, no key
              Cloud SQL for PostgreSQL 18            Cloud Storage bucket <project>-verdikt-blobs
              (daily backups, point-in-time recovery)
```

`scripts/gcp/deploy.sh` builds all of it, and running it again changes only what differs from its settings. The sections below say what it does and why, then how to run the server from day to day.

## Before you start

- The server keeps its blobs in a bucket from version 0.8.0: deploy that version or a later one, never `latest`.
- A Google Cloud project with billing, and the [`gcloud` CLI](https://cloud.google.com/sdk/docs/install) signed in as an owner of the project (`gcloud auth login`).
- `openssl`, to draw the database password.
- A domain name whose DNS you can edit: members connect to `https://<domain>`. Choose it for good: every invitation link and every connected Mac uses it.

## Deploy

```bash
PROJECT=<project id> DOMAIN=verdikt.example.com ORG_NAME="Example" scripts/gcp/deploy.sh
```

| Variable               | Meaning                                                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `PROJECT`              | The id of the Google Cloud project. Required.                                                                                     |
| `DOMAIN`               | The host name members use, without `https://`. Required.                                                                          |
| `ORG_NAME`             | The name of the organization, `VERDIKT_ORGANIZATION_NAME`. Required.                                                              |
| `REGION`               | `europe-west1` by default.                                                                                                        |
| `VERSION`              | The server's image tag: the one the service runs, or `0.8.0` the first time. Always a release: the script refuses `latest`.       |
| `SELF_UPDATE`          | `off` by default. `on` lets an owner or an admin update the server from the app: see [Update from the app](#update-from-the-app). |
| `DB_TIER`              | The Cloud SQL machine, `db-custom-1-3840` (one dedicated core, 3.75 GB) by default. Avoid `db-f1-micro`, which has no SLA.        |
| `TRUSTED_PROXIES`      | `2` by default: see [The members' addresses](#the-members-addresses).                                                             |
| `INGRESS`              | `internal-and-cloud-load-balancing` by default: the service answers only through the load balancer.                               |
| `CONVERSATIONS_MAX_GB` | `VERDIKT_CONVERSATIONS_MAX_GB`, `20` by default.                                                                                  |

The first run takes about fifteen minutes, most of it for the Cloud SQL instance. It ends with the address of the load balancer:

1. At your registrar, create an `A` record from the domain to that address.
2. Wait for the certificate: Google issues it once the record resolves, within minutes to an hour. `gcloud compute ssl-certificates describe verdikt-cert --global --format='value(managed.status)'` says `ACTIVE` then.
3. Check the server: `curl -fsS https://verdikt.example.com/ready` answers `200`.
4. Create the owner's account with the [first admin link](#the-first-admin-link).

To move a server that already holds an organization, follow [Move a server from a computer](#move-a-server-from-a-computer) instead: the database and the bucket receive its data before the server first starts.

## Move a server from a computer

The server of [Self-hosting](self-hosting.md) keeps its data in two places: the Postgres database and the blob folder. Both move, to the same moment, so the server stays stopped from the dump to the end. Each command runs on the computer that runs it today, from the folder of its `docker-compose.yml`.

1. Stop the server, and leave the database running: `docker compose stop server`.
2. Dump the database, without its owner, which Cloud SQL names differently, and without the `\restrict` lines of `pg_dump` 18, which only `psql` reads:

   ```bash
   docker compose exec -T postgres pg_dump -U verdikt --no-owner --no-acl verdikt | grep -vE '^\\(un)?restrict ' > verdikt.sql
   ```

3. Build the infrastructure without the service: `PROJECT=<project> DOMAIN=<domain> ORG_NAME="<name>" scripts/gcp/deploy.sh --infra-only`. The database `verdikt` is there, empty, with the `C` collation.
4. Import the dump through a bucket of its own, which Cloud SQL reads with its own service account, then delete that bucket: it holds every document in clear.

   ```bash
   gcloud storage buckets create gs://<project>-verdikt-import --project=<project> --location=europe-west1 --uniform-bucket-level-access
   gcloud storage cp verdikt.sql gs://<project>-verdikt-import/
   gcloud storage buckets add-iam-policy-binding gs://<project>-verdikt-import --role=roles/storage.objectViewer \
     --member="serviceAccount:$(gcloud sql instances describe verdikt-pg --project=<project> --format='value(serviceAccountEmailAddress)')"
   gcloud sql import sql verdikt-pg gs://<project>-verdikt-import/verdikt.sql --project=<project> --database=verdikt --user=verdikt
   gcloud storage rm --recursive gs://<project>-verdikt-import
   ```

5. Copy the blobs into the bucket. With an image that has the `copy-blobs` command, which checks each blob once copied and can be run again:

   ```bash
   gcloud auth application-default login
   docker run --rm -v <compose project>_blob-data:/blobs:ro \
     -v "$HOME/.config/gcloud/application_default_credentials.json:/adc.json:ro" -e GOOGLE_APPLICATION_CREDENTIALS=/adc.json \
     ghcr.io/verdikt-sh/verdikt-server:<version> node dist/cli.js copy-blobs --from disk:/blobs --to gcs:<project>-verdikt-blobs
   ```

   `docker volume ls` names the volume, such as `verdikt-server_blob-data`. With an older image, copy the folder out of the volume, then with `gcloud`, leaving out the files whose name holds a dot, which the server writes while it saves a blob:

   ```bash
   docker run --rm -v <compose project>_blob-data:/blobs:ro -v "$PWD/blobs:/out" alpine cp -a /blobs/. /out
   gcloud storage rsync --recursive --exclude='.*\..*' blobs gs://<project>-verdikt-blobs
   ```

6. Check that the bucket holds as many blobs as the folder: `find blobs -type f ! -name '*.*' | wc -l` (or `docker run --rm -v <compose project>_blob-data:/blobs:ro alpine sh -c "find /blobs -type f ! -name '*.*' | wc -l"`) and `gcloud storage ls --recursive 'gs://<project>-verdikt-blobs/**' | wc -l`.
7. Deploy the service: run the script again without `--infra-only`, then follow the steps of [Deploy](#deploy) from the `A` record on. Skip the first admin link: the owner's account moved with the database.
8. Each member points Verdikt at `https://<domain>`: their accounts and their sessions moved with the database.

Keep the computer's volumes until the members have worked on the new server for a while: `docker compose start server` brings the old one back as it was, without what was written on Google Cloud since.

## What the script builds

Each step creates what is missing and leaves what exists; the Cloud Run service and the jobs are rewritten from the script's settings each time, so a change made by hand in the console is undone on the next run.

### The image

Cloud Run does not pull from `ghcr.io` itself. The script creates an Artifact Registry repository named `ghcr`, in [remote mode](https://cloud.google.com/artifact-registry/docs/repositories/remote-repo), that mirrors `ghcr.io`: the service runs `europe-west1-docker.pkg.dev/<project>/ghcr/verdikt-sh/verdikt-server:<version>`, the same image as on `ghcr.io`.

### The service account

The server runs as `verdikt-server@<project>.iam.gserviceaccount.com`, with no key. It holds `roles/cloudsql.client` on the project, `roles/storage.objectUser` on the bucket, and `roles/secretmanager.secretAccessor` on its two secrets, and nothing else unless `SELF_UPDATE=on` ([Update from the app](#update-from-the-app)).

### The database

- **Cloud SQL for PostgreSQL 18**, instance `verdikt-pg`, Enterprise edition, with a daily backup at 02:00 UTC kept 14 days, point-in-time recovery, and deletion protection.
- **A direct connection, through the Cloud SQL socket** Cloud Run mounts under `/cloudsql/`: the connector encrypts it, and the instance opens no network to anyone. The server needs a direct connection, never a pooler in transaction mode ([Self-hosting](self-hosting.md#settings)).
- **The password** is drawn once and kept in the secret `verdikt-db-password`; the secret `verdikt-database-url` holds the whole `DATABASE_URL`, `postgres://verdikt:<password>@/verdikt?host=/cloudsql/<project>:<region>:verdikt-pg`, which the service reads at each start. To change the password, add a version to `verdikt-db-password` and run the script again.
- **The `C` collation** (ADR-0032). `gcloud` cannot set the collation of a Postgres database, so the script runs a Cloud Run job, `verdikt-create-database`, that creates the database with `psql` (`template template0 encoding 'UTF8' lc_collate 'C' lc_ctype 'C'`) when it does not exist yet, and prints its collation. A database keeps the collation it was created with: this happens before any data.

### The bucket

`gs://<project>-verdikt-blobs`, in the same region, with uniform access and public access prevented. It has no retention policy, which would refuse the deletion of the object the server writes at each start to check the bucket, and keeps Google's [soft delete](https://cloud.google.com/storage/docs/soft-delete) at its default of 7 days. [Blob store](self-hosting.md#blob-store) says how the server uses it.

### The Cloud Run service

| Setting                                    | Value                                                    | Why                                                                                                                                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instances                                  | at least 1, at most 1                                    | The limits on sign-in and link attempts are counted in each instance's memory ([#117](https://github.com/verdikt-sh/verdikt/issues/117)). A deployment briefly runs a second one; the migration lock keeps that safe. |
| CPU                                        | always allocated (`cpu-throttling: false`), 1 CPU, 1 GiB | The server works outside requests: it listens to Postgres for changes and pings each Mac's WebSocket every 30 seconds. With CPU only during requests, both stall.                                                     |
| Request timeout                            | 3600 s                                                   | The longest Cloud Run allows. Each Mac's WebSocket is closed after an hour at most; the app opens it again and catches up, with nothing lost.                                                                         |
| Startup probe                              | `GET /ready`, every 10 s, 24 times                       | The server opens its port before it reaches the database and migrates. Cloud Run sends it traffic once `/ready` answers 200, and restarts it after 240 seconds without.                                               |
| Liveness probe                             | `GET /health`, every 30 s, 3 times                       | `/health` answers while the process is alive. `/ready` would kill the server each time Cloud SQL restarts for maintenance.                                                                                            |
| Port                                       | 3000                                                     | The image's port.                                                                                                                                                                                                     |
| `DATABASE_URL`                             | from Secret Manager                                      | Never in plain text in the service.                                                                                                                                                                                   |
| `VERDIKT_BLOB_STORE`, `VERDIKT_GCS_BUCKET` | `gcs`, the bucket                                        | An instance's disk is lost when it stops.                                                                                                                                                                             |
| Invokers                                   | `allUsers`                                               | The server signs its members in itself. If an organization policy refuses `allUsers` ("domain restricted sharing"), allow it for this project.                                                                        |

The script writes the service as a YAML file and applies it with `gcloud run services replace`, so the service is always what the script says.

### The load balancer

A global external Application Load Balancer, with a Google-managed certificate for the domain and a serverless network endpoint group pointing at the service: `verdikt-neg`, `verdikt-be`, `verdikt-lb`, `verdikt-cert`, `verdikt-https`, `verdikt-ip` and `verdikt-fr`. It passes WebSockets through as they are. Its backend has no timeout of its own: with a serverless backend, Cloud Run's request timeout applies.

[Cloud Run domain mapping](https://cloud.google.com/run/docs/mapping-custom-domains) is a cheaper way to the same domain, in preview and in some regions only, `europe-west1` among them. With it, set `INGRESS=all` and check `TRUSTED_PROXIES` again, as below.

### The members' addresses

The server limits link and sign-in attempts per address, which it reads from `X-Forwarded-For` through `TRUSTED_PROXIES`. Behind the load balancer, the header holds the member's address, then the load balancer's: `2` hops is the value to start with. Check it once deployed: sign in from a Mac, then compare the address of its request in the server's logs with the address the Mac goes out from (`curl -s https://ifconfig.me`). Left empty, every member shares one limit.

## The first admin link

The server writes it to its logs after its first start, once the database is migrated. Read it with:

```bash
gcloud logging read --project=<project> --limit=1 --format='value(jsonPayload.msg)' \
  'resource.type="cloud_run_revision" AND jsonPayload.msg:"Open this link"'
```

Or issue a new one, which cancels the previous one, with the job the script created, and read it from the job's logs:

```bash
gcloud run jobs execute verdikt-admin-link --project=<project> --region=europe-west1 --wait
gcloud logging read --project=<project> --limit=1 --format='value(textPayload)' \
  'resource.type="cloud_run_job" AND resource.labels.job_name="verdikt-admin-link" AND textPayload:"/invite/"'
```

Open it on the Mac where Verdikt is installed, or paste it under **Set up a new organization** in Settings → Organization. [The first admin link](self-hosting.md#the-first-admin-link) says how long it works and when the command refuses.

## Check

- `curl -fsS https://<domain>/ready` answers `200`.
- A document shared from a Mac appears in the bucket: `gcloud storage ls gs://<project>-verdikt-blobs --recursive | head`.
- A second Mac sees it without being brought to the front: its WebSocket goes through.
- The address the server logs for a request is the member's (see above).

## Watch

- An [uptime check](https://cloud.google.com/monitoring/uptime-checks) on `https://<domain>/ready`, with an alert by email:

  ```bash
  gcloud monitoring uptime create verdikt-ready --project=<project> \
    --resource-type=uptime-url --resource-labels=host=<domain>,project_id=<project> \
    --protocol=https --path=/ready
  ```

- A budget with an alert, under Billing → Budgets & alerts.
- The server exits with code 1 when a step of its start fails, such as a migration or the bucket check: Cloud Run then restarts it, and the cause is in the logs of the revision.

## Back up and restore

- **The database**: Cloud SQL takes a backup every day and keeps the write-ahead log for point-in-time recovery. Restore to a new instance with `gcloud sql instances clone verdikt-pg verdikt-pg-restored --point-in-time=<RFC 3339 time>`, then point `verdikt-database-url` at it.
- **The bucket**: soft delete brings back an object deleted in the last 7 days. For a copy that outlives the bucket, follow [Back up and restore](self-hosting.md#back-up-and-restore).

The database names the blobs and the bucket holds them: restore the bucket first, then the database, to the same moment.

## Update

When the app tells your members that the server needs an update, or for each stable release:

```bash
PROJECT=<project> DOMAIN=<domain> ORG_NAME="<name>" VERSION=<new version> scripts/gcp/deploy.sh
```

The script says which version it deploys before it changes the service. Without `VERSION` it keeps the one the service runs, and stops when it cannot tell which.

Cloud Run starts a new revision, sends it traffic once its `/ready` answers, and stops the old one. The new server migrates the database on its first start. Migrations only move forward and an older server refuses a database a newer one migrated, so take a backup first when the release migrates: `gcloud sql backups create --instance=verdikt-pg --project=<project>`.

### Update from the app

When a newer stable release is published, the app tells the owners and the admins of the organization, never the members. **Update server** shows the command above, or runs the update itself once you allowed it:

```bash
PROJECT=<project> DOMAIN=<domain> ORG_NAME="<name>" SELF_UPDATE=on scripts/gcp/deploy.sh
```

Give `SELF_UPDATE=on` each time you run the script: without it, the script takes the rights back, and fails when it could not.

**The rights it gives**, to the server's own service account:

- `verdiktServerUpdater`, a role of your project with `run.services.get` and `run.services.update` alone, on this one service;
- `roles/iam.serviceAccountUser` on itself, which Cloud Run asks of whoever deploys a service that runs as it;
- `roles/artifactregistry.reader` on the `ghcr` repository, to deploy the image it holds.

**What that costs.** Google Cloud has no right to change the image alone. With `SELF_UPDATE=on`, whoever takes over the server can change its own service for good: another image, another command, other variables. That the server only installs the official image, at a higher version, is a rule of its code, which someone who took it over no longer follows. They reach no other service this way. Leave `SELF_UPDATE` off if that is more than you want to give, and update with the script.

**What it installs.** The server asks GitHub whether the release is still published, and refuses one that was deleted or made a draft again, or that it could not check, so it needs to reach `github.com`. It then resolves the version to the digest of its image in the `ghcr` repository, deploys that digest, and writes both in its logs. The annotation `verdikt.sh/version` of the revision names the version: the script reads it to keep the version that runs.

**What happens.** Cloud Run starts a new revision and keeps the old one serving until the new one is ready, so nobody is cut off. When the new revision does not get ready, the old one stays, and the app says so. If the new revision had already migrated the database, the old one refuses it at its next start: restore the backup. The logs of the service say who asked, and which digest was deployed.

The server refuses when its traffic is held on one revision, as after [Roll back](#roll-back): `gcloud run services update-traffic verdikt-server --to-latest --region=europe-west1 --project=<project>` lets it go. The job `verdikt-admin-link` keeps the version of the last run of the script: run the script again before you use it.

## Roll back

List the revisions, then send all the traffic back to the previous one:

```bash
gcloud run revisions list --service=verdikt-server --region=europe-west1 --project=<project>
gcloud run services update-traffic verdikt-server --region=europe-west1 --project=<project> \
  --to-revisions=<previous revision>=100
```

This is enough when the new version did not migrate the database. When it did, the older server refuses the database: restore it to the moment before the update ([Back up and restore](#back-up-and-restore)), then roll back. Run the script with the older `VERSION` afterwards, so that its next run does not deploy the newer one again.
