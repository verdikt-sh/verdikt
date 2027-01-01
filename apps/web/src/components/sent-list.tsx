import type {
  DeviceStorageChoices,
  SendKind,
  ServerConnection,
} from "@repo/sdk";
import type { AccessLink } from "@repo/sdk/server";

import { PageSection } from "~/components/app-shell/page";
import { THIS_DEVICE } from "~/lib/secret-place";
import { CONVERSATION_KINDS, sentLines } from "~/lib/sent-kinds";

type SentListProps = {
  organisation: ServerConnection["organisation"]["name"] | null;
  rules: AccessLink["sendRules"];
  copiesConversations: boolean;
  choices: DeviceStorageChoices | null;
  mayReturn: boolean;
};

const NOTHING_LEFT_OUT: ReadonlySet<SendKind> = new Set();

export function SentList({
  organisation,
  rules,
  copiesConversations,
  choices,
  mayReturn,
}: SentListProps) {
  const name = organisation ?? "the organization";
  const lines = sentLines({
    rules,
    choices,
    leavesOut: copiesConversations ? NOTHING_LEFT_OUT : CONVERSATION_KINDS,
  });
  return (
    <PageSection
      look="ruled"
      title={`What is sent to ${name}`}
      titleRole="group"
    >
      <ul className="divide-y divide-border/60">
        {lines.map(({ name: kind, detail, when }) => (
          <li
            key={kind}
            className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-1 py-2"
          >
            <div className="min-w-0 flex-[1_1_12rem]">
              <div className="text-item">{kind}</div>
              <div className="mt-0.5 text-item-detail-muted">{detail}</div>
            </div>
            <span className="shrink-0 text-intro-muted">{when}</span>
          </li>
        ))}
      </ul>
      <p className="py-3 text-note-muted">
        {rules === null
          ? "These are the usual rules: the organization can set its own, and Settings shows them once you are in. "
          : ""}
        {mayReturn
          ? `If you were the last one in it on ${THIS_DEVICE.device}, your choices there apply again. `
          : ""}
        Only for the tasks of {name}. Personal tasks are never sent. You can
        change your choices in Settings, under Storage.
      </p>
    </PageSection>
  );
}
