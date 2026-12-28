#!/usr/bin/env bash
# Deploys the Verdikt server on Google Cloud: Cloud Run, Cloud SQL, a Cloud
# Storage bucket, Secret Manager and a global external Application Load
# Balancer. Run it again at will: each step creates what is missing and leaves
# what exists, and the service and its jobs are rewritten from the settings
# below. docs/self-hosting-gcp.md explains each step.
#
#   PROJECT=my-project DOMAIN=verdikt.example.com ORG_NAME="Example" \
#     scripts/gcp/deploy.sh [--infra-only]
#
# --infra-only stops before the Cloud Run service, its job and the load
# balancer: the empty database is there to restore a dump into, and the bucket
# to copy blobs into, before the server first starts.
set -euo pipefail

usage() {
  sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
  cat <<'EOF'

Required: PROJECT, DOMAIN, ORG_NAME.
Optional: REGION (europe-west1), VERSION (the one the service runs, or 0.8.0 the
first time), DB_TIER (db-custom-1-3840), TRUSTED_PROXIES (2),
INGRESS (internal-and-cloud-load-balancing), CONVERSATIONS_MAX_GB (20),
SELF_UPDATE (off; on lets an admin update the server from the app).
EOF
}

infra_only=false
for arg in "$@"; do
  case "$arg" in
    --infra-only) infra_only=true ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      exit 2
      ;;
  esac
done

: "${PROJECT:?Set PROJECT to the id of the Google Cloud project}"
: "${DOMAIN:?Set DOMAIN to the host name members will use, such as verdikt.example.com}"
: "${ORG_NAME:?Set ORG_NAME to the name of the organization}"
REGION="${REGION:-europe-west1}"
VERSION="${VERSION:-}"
DB_TIER="${DB_TIER:-db-custom-1-3840}"
TRUSTED_PROXIES="${TRUSTED_PROXIES:-2}"
INGRESS="${INGRESS:-internal-and-cloud-load-balancing}"
CONVERSATIONS_MAX_GB="${CONVERSATIONS_MAX_GB:-20}"
SELF_UPDATE="${SELF_UPDATE:-off}"

FIRST_VERSION=0.8.0
PLAIN_VERSION='^[0-9]+\.[0-9]+\.[0-9]+$'

if [[ -n "$VERSION" && ! "$VERSION" =~ $PLAIN_VERSION ]]; then
  echo "Pin VERSION to a stable release, such as 0.8.0." >&2
  exit 2
fi
if [[ "$SELF_UPDATE" != on && "$SELF_UPDATE" != off ]]; then
  echo "Set SELF_UPDATE to on or off." >&2
  exit 2
fi

SERVICE=verdikt-server
SQL_INSTANCE=verdikt-pg
DATABASE=verdikt
DB_USER=verdikt
REPOSITORY=ghcr
BUCKET="${BUCKET:-$PROJECT-verdikt-blobs}"
SA_NAME=verdikt-server
SA="$SA_NAME@$PROJECT.iam.gserviceaccount.com"
CONNECTION="$PROJECT:$REGION:$SQL_INSTANCE"
UPDATER_ROLE=verdiktServerUpdater
PASSWORD_SECRET=verdikt-db-password
URL_SECRET=verdikt-database-url

gc() { gcloud --project="$PROJECT" --quiet "$@"; }
exists() { gc "$@" >/dev/null 2>&1; }
step() { printf '\n==> %s\n' "$*"; }

# The version the service runs, which an admin may have installed from the app
# since the last run: going back to an older one would meet a database it
# refuses. An update from the app deploys a digest and names the version in an
# annotation.
running_version() {
  local found service image version
  found="$(gc run services list --region="$REGION" \
    --filter="metadata.name=$SERVICE" --format='value(metadata.name)')" || return 1
  if [[ -z "$found" ]]; then
    echo "$FIRST_VERSION"
    return
  fi
  service="$(gc run services describe "$SERVICE" --region="$REGION" --format=json)" || return 1
  image="$(awk -F'"' '$2 == "image" { print $4; exit }' <<<"$service")"
  if [[ "$image" == *@* ]]; then
    version="$(awk -F'"' '$2 == "verdikt.sh/version" { print $4; exit }' <<<"$service")"
  else
    version="${image##*:}"
  fi
  if [[ ! "$version" =~ $PLAIN_VERSION ]]; then
    echo "The service runs $image, which names no release. Set VERSION to the one to deploy." >&2
    return 1
  fi
  echo "$version"
}

# Takes a right back. That it was never given is fine; anything else is not.
remove_binding() {
  local answer
  if ! answer="$(gc "$@" 2>&1 >/dev/null)" &&
    [[ "$answer" != *"Policy binding"*"not found!"* ]]; then
    printf '%s\n' "$answer" >&2
    echo "A right of $SA could not be taken back: $*" >&2
    return 1
  fi
}

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT

step "APIs"
gc services enable run.googleapis.com sqladmin.googleapis.com \
  secretmanager.googleapis.com storage.googleapis.com compute.googleapis.com \
  artifactregistry.googleapis.com logging.googleapis.com monitoring.googleapis.com

[[ -n "$VERSION" ]] || VERSION="$(running_version)"
step "Version to deploy: $VERSION"
IMAGE="$REGION-docker.pkg.dev/$PROJECT/$REPOSITORY/verdikt-sh/verdikt-server:$VERSION"

step "Image: an Artifact Registry repository that mirrors ghcr.io"
if ! exists artifacts repositories describe "$REPOSITORY" --location="$REGION"; then
  gc artifacts repositories create "$REPOSITORY" --location="$REGION" \
    --repository-format=docker --mode=remote-repository \
    --remote-repo-config-desc="GitHub Container Registry" \
    --remote-docker-repo=https://ghcr.io
fi

step "Service account $SA"
if ! exists iam service-accounts describe "$SA"; then
  gc iam service-accounts create "$SA_NAME" --display-name="Verdikt server"
fi
gc projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" \
  --role=roles/cloudsql.client --condition=None >/dev/null

step "Database password, in Secret Manager"
if ! exists secrets describe "$PASSWORD_SECRET"; then
  # Hex only, so the password needs no escaping inside a URL.
  openssl rand -hex 32 | tr -d '\n' |
    gc secrets create "$PASSWORD_SECRET" --replication-policy=automatic --data-file=-
fi
password="$(gc secrets versions access latest --secret="$PASSWORD_SECRET")"

step "Cloud SQL instance $SQL_INSTANCE (several minutes the first time)"
if ! exists sql instances describe "$SQL_INSTANCE"; then
  gc sql instances create "$SQL_INSTANCE" --region="$REGION" \
    --database-version=POSTGRES_18 --edition=ENTERPRISE --tier="$DB_TIER" \
    --backup-start-time=02:00 --enable-point-in-time-recovery \
    --retained-backups-count=14 --deletion-protection
fi
if exists sql users describe "$DB_USER" --instance="$SQL_INSTANCE"; then
  gc sql users set-password "$DB_USER" --instance="$SQL_INSTANCE" --password="$password"
else
  gc sql users create "$DB_USER" --instance="$SQL_INSTANCE" --password="$password"
fi

step "Database URL, in Secret Manager"
database_url="postgres://$DB_USER:$password@/$DATABASE?host=/cloudsql/$CONNECTION"
if ! exists secrets describe "$URL_SECRET"; then
  printf '%s' "$database_url" |
    gc secrets create "$URL_SECRET" --replication-policy=automatic --data-file=-
elif [[ "$(gc secrets versions access latest --secret="$URL_SECRET")" != "$database_url" ]]; then
  printf '%s' "$database_url" | gc secrets versions add "$URL_SECRET" --data-file=-
fi
for secret in "$PASSWORD_SECRET" "$URL_SECRET"; do
  gc secrets add-iam-policy-binding "$secret" --member="serviceAccount:$SA" \
    --role=roles/secretmanager.secretAccessor >/dev/null
done

create_database_script() {
  cat <<EOF
if [ -z "\$(psql -tAc "select 1 from pg_database where datname = '$DATABASE'")" ]; then
  psql -v ON_ERROR_STOP=1 -c "create database $DATABASE owner $DB_USER template template0 encoding 'UTF8' lc_collate 'C' lc_ctype 'C'"
fi
psql -tAc "select 'collation: ' || datcollate from pg_database where datname = '$DATABASE'"
EOF
}

step "Database $DATABASE, with the C collation (ADR-0032)"
# gcloud cannot set the collation of a Postgres database: a job creates it with
# psql, through the same Cloud SQL socket the server uses, unless it exists.
gc run jobs deploy verdikt-create-database --region="$REGION" \
  --image=postgres:18-alpine --service-account="$SA" \
  --set-cloudsql-instances="$CONNECTION" \
  --set-secrets="PGPASSWORD=$PASSWORD_SECRET:latest" \
  --set-env-vars="PGHOST=/cloudsql/$CONNECTION,PGUSER=$DB_USER,PGDATABASE=postgres" \
  --max-retries=0 --task-timeout=300 --command=sh \
  --args="^|^-ec|$(create_database_script)"
gc run jobs execute verdikt-create-database --region="$REGION" --wait

step "Bucket gs://$BUCKET"
if ! exists storage buckets describe "gs://$BUCKET"; then
  # No retention policy: the server deletes the object it writes to check the
  # bucket. Soft delete stays on, at its default of 7 days.
  gc storage buckets create "gs://$BUCKET" --location="$REGION" \
    --uniform-bucket-level-access --public-access-prevention
fi
gc storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member="serviceAccount:$SA" --role=roles/storage.objectUser >/dev/null

if [[ "$infra_only" == true ]]; then
  step "Done: infrastructure only"
  echo "The database and the bucket are empty and ready. Move your data in,"
  echo "then run this script again without --infra-only."
  exit 0
fi

env_vars=(
  "VERDIKT_PUBLIC_URL=https://$DOMAIN"
  "VERDIKT_ORGANIZATION_NAME=$ORG_NAME"
  "VERDIKT_BLOB_STORE=gcs"
  "VERDIKT_GCS_BUCKET=$BUCKET"
  "VERDIKT_CONVERSATIONS_MAX_GB=$CONVERSATIONS_MAX_GB"
  "LOG_LEVEL=info"
)
service_env_vars=("${env_vars[@]}")
if [[ "$SELF_UPDATE" == on ]]; then
  service_env_vars+=("VERDIKT_UPDATES=cloud-run")
fi

yaml_quote() { printf "'%s'" "${1//\'/\'\'}"; }

step "Cloud Run service $SERVICE, image $IMAGE"
{
  cat <<EOF
apiVersion: serving.knative.dev/v1
kind: Service
metadata:
  name: $SERVICE
  annotations:
    run.googleapis.com/ingress: $INGRESS
spec:
  template:
    metadata:
      annotations:
        # One instance: the rate limits are counted in memory (#117).
        autoscaling.knative.dev/minScale: "1"
        autoscaling.knative.dev/maxScale: "1"
        # CPU outside requests: the LISTEN client and the WebSocket pings.
        run.googleapis.com/cpu-throttling: "false"
        run.googleapis.com/cloudsql-instances: $CONNECTION
    spec:
      serviceAccountName: $SA
      # A WebSocket lasts at most this long; the app opens it again.
      timeoutSeconds: 3600
      containers:
        - image: $IMAGE
          ports:
            - containerPort: 3000
          resources:
            limits:
              cpu: "1"
              memory: 1Gi
          env:
            - name: TRUSTED_PROXIES
              value: $(yaml_quote "$TRUSTED_PROXIES")
            - name: DATABASE_URL
              valueFrom:
                secretKeyRef:
                  name: $URL_SECRET
                  key: latest
EOF
  for pair in "${service_env_vars[@]}"; do
    printf '            - name: %s\n              value: %s\n' \
      "${pair%%=*}" "$(yaml_quote "${pair#*=}")"
  done
  cat <<EOF
          # Waiting for the database and migrating may take a while: up to
          # 240 seconds before Cloud Run gives up on the instance.
          startupProbe:
            httpGet:
              path: /ready
              port: 3000
            periodSeconds: 10
            timeoutSeconds: 5
            failureThreshold: 24
          # /health, not /ready: a database restart must not kill the server.
          livenessProbe:
            httpGet:
              path: /health
              port: 3000
            periodSeconds: 30
            timeoutSeconds: 5
            failureThreshold: 3
EOF
} >"$workdir/service.yaml"
gc run services replace "$workdir/service.yaml" --region="$REGION"
# The server signs its members in itself: Cloud Run lets every request in.
gc run services add-iam-policy-binding "$SERVICE" --region="$REGION" \
  --member=allUsers --role=roles/run.invoker >/dev/null

step "Updates from the app: $SELF_UPDATE"
custom_role="projects/$PROJECT/roles/$UPDATER_ROLE"
member="serviceAccount:$SA"
if [[ "$SELF_UPDATE" == on ]]; then
  # The server may change this one service, run it as its own service account,
  # and read the image it deploys. Nothing else.
  role_action=create
  if exists iam roles describe "$UPDATER_ROLE"; then
    role_action=update
  fi
  gc iam roles "$role_action" "$UPDATER_ROLE" --title="Verdikt server updater" \
    --permissions=run.services.get,run.services.update --stage=GA >/dev/null
  gc run services add-iam-policy-binding "$SERVICE" --region="$REGION" \
    --member="$member" --role="$custom_role" >/dev/null
  gc iam service-accounts add-iam-policy-binding "$SA" \
    --member="$member" --role=roles/iam.serviceAccountUser >/dev/null
  gc artifacts repositories add-iam-policy-binding "$REPOSITORY" \
    --location="$REGION" --member="$member" \
    --role=roles/artifactregistry.reader >/dev/null
else
  remove_binding run services remove-iam-policy-binding "$SERVICE" \
    --region="$REGION" --member="$member" --role="$custom_role"
  remove_binding iam service-accounts remove-iam-policy-binding "$SA" \
    --member="$member" --role=roles/iam.serviceAccountUser
  remove_binding artifacts repositories remove-iam-policy-binding "$REPOSITORY" \
    --location="$REGION" --member="$member" \
    --role=roles/artifactregistry.reader
fi

step "Job verdikt-admin-link: issues a new first admin link"
joined_env="$(
  IFS='|'
  echo "${env_vars[*]}"
)"
gc run jobs deploy verdikt-admin-link --region="$REGION" --image="$IMAGE" \
  --service-account="$SA" --set-cloudsql-instances="$CONNECTION" \
  --set-secrets="DATABASE_URL=$URL_SECRET:latest" \
  --set-env-vars="^|^$joined_env" \
  --max-retries=0 --command=node --args=dist/cli.js,first-admin-link

step "Load balancer for https://$DOMAIN"
if ! exists compute network-endpoint-groups describe verdikt-neg --region="$REGION"; then
  gc compute network-endpoint-groups create verdikt-neg --region="$REGION" \
    --network-endpoint-type=serverless --cloud-run-service="$SERVICE"
fi
if ! exists compute backend-services describe verdikt-be --global; then
  # No --timeout: a serverless backend ignores it, and Cloud Run's own
  # timeout (3600 s above) bounds the WebSockets.
  gc compute backend-services create verdikt-be --global \
    --load-balancing-scheme=EXTERNAL_MANAGED
  gc compute backend-services add-backend verdikt-be --global \
    --network-endpoint-group=verdikt-neg --network-endpoint-group-region="$REGION"
fi
if ! exists compute url-maps describe verdikt-lb --global; then
  gc compute url-maps create verdikt-lb --global --default-service=verdikt-be
fi
if ! exists compute ssl-certificates describe verdikt-cert --global; then
  gc compute ssl-certificates create verdikt-cert --global --domains="$DOMAIN"
fi
if ! exists compute target-https-proxies describe verdikt-https --global; then
  gc compute target-https-proxies create verdikt-https --global \
    --url-map=verdikt-lb --ssl-certificates=verdikt-cert
fi
if ! exists compute addresses describe verdikt-ip --global; then
  gc compute addresses create verdikt-ip --global
fi
if ! exists compute forwarding-rules describe verdikt-fr --global; then
  gc compute forwarding-rules create verdikt-fr --global \
    --load-balancing-scheme=EXTERNAL_MANAGED --address=verdikt-ip \
    --target-https-proxy=verdikt-https --ports=443
fi

address="$(gc compute addresses describe verdikt-ip --global --format='value(address)')"
certificate="$(gc compute ssl-certificates describe verdikt-cert --global --format='value(managed.status)')"

step "Done"
cat <<EOF
DNS:          an A record $DOMAIN -> $address at your registrar.
Certificate:  $certificate (ACTIVE once the A record resolves; minutes to an hour).
Ready check:  curl -fsS https://$DOMAIN/ready
First admin:  gcloud logging read --project=$PROJECT --limit=1 --format='value(jsonPayload.msg)' \\
                'resource.type="cloud_run_revision" AND jsonPayload.msg:"Open this link"'
              or: gcloud run jobs execute verdikt-admin-link --project=$PROJECT --region=$REGION --wait
EOF
