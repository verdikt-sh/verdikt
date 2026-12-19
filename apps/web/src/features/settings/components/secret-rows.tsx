import type { KeptSecret, ShellSecret } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { formatAgo } from "~/lib/date-format";
import { flowListText } from "~/lib/secret-place";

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

function keptDetail(secret: KeptSecret, now: Date): string {
  const parts = [
    secret.preview,
    secret.replacedAt === null
      ? `added ${since(secret.setAt, now)}`
      : `replaced ${since(secret.replacedAt, now)}`,
  ];
  if (secret.flows !== null) {
    parts.push(`only for ${flowListText(secret.flows)}`);
  }
  return parts.join(" · ");
}

function usedBy(flows: string[]): string {
  return flows.length === 0
    ? "used by no flow"
    : `used by ${flowListText(flows)}`;
}

function lastUsed(secret: KeptSecret, now: Date): string {
  return secret.usedAt === null
    ? "never used"
    : `last used ${since(secret.usedAt, now)}`;
}

export function KeptSecretRows({
  label,
  secrets,
  now,
  onReplace,
  onDelete,
}: KeptSecretRowsProps) {
  if (secrets.length === 0) {
    return <p className="text-row-muted">No secret kept yet.</p>;
  }
  return (
    <Card size="list" role="list" aria-label={label}>
      {secrets.map((secret) => (
        <div
          role="listitem"
          key={secret.name}
          className="flex min-h-16 items-center gap-4 px-4 py-2.5"
        >
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-row font-medium">
              {secret.name}
            </div>
            <div className="mt-0.5 truncate text-item-detail-muted">
              {keptDetail(secret, now)}
            </div>
            <div className="truncate text-item-detail-muted">
              {usedBy(secret.usedBy)} · {lastUsed(secret, now)}
            </div>
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Replace ${secret.name}`}
            onClick={(event) => {
              onReplace(secret, event.currentTarget);
            }}
          >
            Replace
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Delete ${secret.name}`}
            onClick={(event) => {
              onDelete(secret, event.currentTarget);
            }}
          >
            Delete
          </Button>
        </div>
      ))}
    </Card>
  );
}

export function ShellSecretRows({ secrets }: { secrets: ShellSecret[] }) {
  if (secrets.length === 0) {
    return (
      <p className="text-row-muted">
        No secret a flow names is set in your shell.
      </p>
    );
  }
  return (
    <Card size="list" role="list" aria-label="Secrets from your shell">
      {secrets.map((secret) => (
        <div
          role="listitem"
          key={secret.name}
          className="flex min-h-12 items-center gap-4 px-4 py-2.5"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-mono text-row font-medium">
                {secret.name}
              </span>
              <Badge variant="tag">shell</Badge>
            </div>
            <div className="mt-0.5 truncate text-item-detail-muted">
              {usedBy(secret.usedBy)}
            </div>
          </div>
        </div>
      ))}
    </Card>
  );
}
