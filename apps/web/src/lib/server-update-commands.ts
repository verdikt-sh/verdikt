import type { OrganisationServerUpdate } from "@repo/sdk";

export type ServerHost = Exclude<OrganisationServerUpdate["way"], "none">;

export const SERVER_HOSTS = [
  { host: "compose", label: "Docker" },
  { host: "cloud-run", label: "Google Cloud" },
] as const satisfies readonly { host: ServerHost; label: string }[];

export const BACKUP_COMMANDS = {
  compose:
    "docker compose exec -T postgres pg_dump -U verdikt verdikt > verdikt.sql",
  "cloud-run":
    "gcloud sql backups create --instance=verdikt-pg --project=<project>",
} as const satisfies Record<ServerHost, string>;

export function updateCommand(host: ServerHost, version: string): string {
  return host === "compose"
    ? "git pull\ndocker compose up --detach --build --wait"
    : `PROJECT=<project> DOMAIN=<domain> ORG_NAME="<name>" \\\n  VERSION=${version} scripts/gcp/deploy.sh`;
}
