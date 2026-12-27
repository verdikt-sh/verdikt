import type { KeptSecret, ShellSecret } from "@repo/sdk";

import { Button } from "~/components/ui/button";
import { SettingNote } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { formatAgo } from "~/lib/date-format";
import { flowListText, secretUserText } from "~/lib/secret-place";

type KeptSecretRowsProps = {
  label: string;
  secrets: KeptSecret[];
  now: Date;
  onReplace: (secret: KeptSecret, opener: HTMLElement) => void;
  onDelete: (secret: KeptSecret, opener: HTMLElement) => void;
};

function since(at: string, now: Date): string {
  return formatAgo(now.getTime() - new Date(at).getTime());
}

function usedBy(flows: string[], tools: string[]): string {
  const users = secretUserText({ flows, tools });
  return users === "" ? "Used by no flow and no tool" : `Used by ${users}`;
}

function keptDetail(secret: KeptSecret, now: Date): string {
  const lastUse =
    secret.usedAt === null
      ? "never used"
      : `last used ${since(secret.usedAt, now)}`;
  const parts = [
    `${usedBy(secret.usedBy, secret.usedByTools)}, ${lastUse}`,
    secret.replacedAt === null
      ? `added ${since(secret.setAt, now)}`
      : `replaced ${since(secret.replacedAt, now)}`,
  ];
  const { flows, tools } = secret;
  if (flows !== null) {
    parts.push(`only for ${secretUserText({ flows, tools })}`);
  }
  return parts.join(" · ");
}

function SecretName({ name, preview }: { name: string; preview?: string }) {
  return (
    <span className="flex min-w-0 items-baseline gap-2.5">
      <span title={name} className="truncate font-mono text-command">
        {name}
      </span>
      {preview !== undefined && (
        <span className="shrink-0 text-item-detail-muted">{preview}</span>
      )}
    </span>
  );
}

export function KeptSecretRows({
  label,
  secrets,
  now,
  onReplace,
  onDelete,
}: KeptSecretRowsProps) {
  if (secrets.length === 0) {
    return (
      <SettingNote>
        Add a token or a key that a script needs, such as SLACK_BOT_TOKEN.
      </SettingNote>
    );
  }
  return (
    <ul aria-label={label} className="divide-y divide-border/60">
      {secrets.map((secret) => (
        <li key={secret.name}>
          <SettingLine
            title={<SecretName name={secret.name} preview={secret.preview} />}
            detail={keptDetail(secret, now)}
          >
            <Button
              size="sm"
              variant="ghost-muted"
              aria-label={`Delete ${secret.name}`}
              onClick={(event) => {
                onDelete(secret, event.currentTarget);
              }}
            >
              Delete
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-label={`Replace ${secret.name}`}
              onClick={(event) => {
                onReplace(secret, event.currentTarget);
              }}
            >
              Replace
            </Button>
          </SettingLine>
        </li>
      ))}
    </ul>
  );
}

export function ShellSecretRows({ secrets }: { secrets: ShellSecret[] }) {
  return (
    <ul
      aria-label="Secrets from your shell"
      className="divide-y divide-border/60"
    >
      {secrets.map((secret) => (
        <li key={secret.name}>
          <SettingLine
            title={<SecretName name={secret.name} />}
            detail={`Used by ${flowListText(secret.usedBy)}`}
          />
        </li>
      ))}
    </ul>
  );
}
