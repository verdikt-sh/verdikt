import type { SendKind, ServerConnection } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { useStorageChoices } from "~/api/server-storage.queries";
import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import { formatNames } from "~/lib/format";
import { kindsSentTo, SENT_KINDS } from "~/lib/sent-kinds";

function sentText(
  sent: ReadonlySet<SendKind> | null,
  copiesConversations: boolean | null,
): string {
  if (sent === null) {
    return "What the organization requires, and what you chose.";
  }
  const names = [
    "tasks",
    "comments",
    "labels",
    ...SENT_KINDS.filter(({ kind }) => sent.has(kind)).map(({ name }) =>
      name.toLowerCase(),
    ),
  ];
  const listed = formatNames(names);
  const all = `${listed.charAt(0).toUpperCase()}${listed.slice(1)}.`;
  if (sent.has("conversations")) {
    return `${all} No other member can read your conversations.`;
  }
  return copiesConversations === true
    ? `${all} Your conversations are not sent.`
    : all;
}

export function SentLine({
  connection: { orgId, copiesConversations },
}: {
  connection: ServerConnection;
}) {
  const choices = useStorageChoices().data ?? null;
  return (
    <SettingLine
      title="What is sent"
      detail={sentText(
        kindsSentTo(choices, { orgId, copiesConversations }),
        copiesConversations,
      )}
    >
      <Button asChild variant="outline" size="sm">
        <Link to="/settings/storage" search={{ scope: orgId }}>
          See what is sent
        </Link>
      </Button>
    </SettingLine>
  );
}
