import type { SecretFound, SecretPlace } from "@repo/sdk";
import type { OfferedNotifierTool } from "@repo/sdk/notification";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useSecretOverview } from "~/api/secret.queries";
import { useToolDetail } from "~/api/tool.queries";
import { Badge } from "~/components/ui/badge";
import { Button, buttonVariants } from "~/components/ui/button";
import { NotifierName } from "~/features/settings/components/notifier-name";
import { SecretEditor } from "~/features/settings/components/secret-editor";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { capitalized } from "~/lib/capitalized";
import { cn } from "~/lib/cn";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type Editing = { name: string; opener: HTMLElement };

function secretText(found: SecretFound, place: SecretPlace | null): string {
  switch (found) {
    case "device": {
      return place === "file"
        ? "In secrets.env."
        : `${capitalized(THIS_DEVICE.keptIn)}.`;
    }
    case "shell": {
      return "From your shell.";
    }
    case "env-file": {
      return "From .env.";
    }
    case "limited": {
      return "Kept, but not for this tool.";
    }
    case "missing": {
      return "Not set yet.";
    }
    case "unreadable": {
      return `${MESSAGES["SECRET.UNREADABLE"].text}.`;
    }
  }
}

export function NotifierSecrets({
  tool: { name: tool, secrets },
}: {
  tool: OfferedNotifierTool;
}) {
  const found = useToolDetail({ repoId: null, name: tool })?.foundSecrets;
  const list = useSecretOverview().data;
  const [editing, setEditing] = useState<Editing | null>(null);
  if (secrets.length === 0) return null;
  return (
    <SettingGroup title="Secrets">
      {secrets.map((name) => {
        const secret = found?.find((one) => one.name === name);
        const isMissing = secret?.found === "missing";
        const action = isMissing ? "Set" : "Change";
        return (
          <SettingLine
            key={name}
            title={
              <>
                <NotifierName name={name} />
                {isMissing && <Badge variant="destructive">Missing</Badge>}
              </>
            }
            detail={
              secret === undefined
                ? undefined
                : secretText(secret.found, list?.place ?? null)
            }
          >
            {list?.place === null ? (
              <Link
                to="/settings/secrets"
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                )}
              >
                Open Secrets
              </Link>
            ) : (
              <Button
                size="sm"
                variant="outline"
                aria-label={`${action} ${name}`}
                disabled={list === undefined}
                onClick={(event) => {
                  setEditing({ name, opener: event.currentTarget });
                }}
              >
                {action}
              </Button>
            )}
          </SettingLine>
        );
      })}
      {editing !== null && list !== undefined && (
        <SecretEditor
          list={list}
          replacing={
            list.kept.find(({ name }) => name === editing.name) ?? null
          }
          asked={editing.name}
          opener={editing.opener}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </SettingGroup>
  );
}
