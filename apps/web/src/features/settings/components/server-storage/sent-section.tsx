import type {
  OrganisationSendRules,
  SendRule,
  ServerConnection,
} from "@repo/sdk";
import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { LoadingIndicator } from "~/components/loading-indicator";
import { useSetSendRule } from "~/features/settings/api/server-storage.mutations";
import { SectionProblem } from "~/features/settings/components/server-storage/section-problem";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import {
  SettingChoice,
  SettingLine,
} from "~/features/settings/components/setting-line";
import { MESSAGES } from "~/lib/messages";
import { notify, notifyFailure } from "~/lib/notify";
import {
  ALWAYS_SENT,
  COMMENTS_STILL_GO,
  CONVERSATION_KINDS,
  ruleOf,
  SEND_RULE_LABELS,
  SENT_KINDS,
  type SentKind,
} from "~/lib/sent-kinds";

type SentSectionProps = {
  connection: ServerConnection;
  sent: UseQueryResult<OrganisationSendRules>;
  manages: boolean;
};

type Requirement = { sentKind: SentKind; opener: HTMLElement | null };

type SentKindLineProps = {
  sentKind: SentKind;
  sent: OrganisationSendRules;
  disabled: boolean;
  onChange: (rule: SendRule) => void;
};

const RULES: readonly SendRule[] = ["required", "choice", "never"];

function SentKindLine({
  sentKind: { kind, name, detail },
  sent: { rules },
  disabled,
  onChange,
}: SentKindLineProps) {
  const entry = rules.find((one) => one.kind === kind);
  const canRequire = entry?.canRequire ?? true;
  return (
    <SettingChoice
      title={name}
      detail={[
        detail,
        kind === "documents" && ruleOf(rules, kind) === "never"
          ? COMMENTS_STILL_GO
          : null,
        canRequire ? null : "Always their choice: it cannot be required.",
        entry?.isFull === true ? MESSAGES["SERVER_STORAGE.FULL"].text : null,
      ]
        .filter((sentence) => sentence !== null)
        .join(" ")}
      value={ruleOf(rules, kind)}
      options={RULES.filter((rule) => canRequire || rule !== "required").map(
        (rule) => ({ value: rule, label: SEND_RULE_LABELS[rule] }),
      )}
      disabled={disabled}
      onValueChange={onChange}
    />
  );
}

function SentKindLines({
  connection,
  sent,
  manages,
}: {
  connection: ServerConnection;
  sent: OrganisationSendRules;
  manages: boolean;
}) {
  const setRule = useSetSendRule(connection.orgId);
  const [asked, setAsked] = useState<Requirement | null>(null);
  const change = ({ kind, name }: SentKind, rule: SendRule): void => {
    setRule.mutateAsync({ kind, rule }).then(
      () => {
        if (rule === "required") {
          notify("SERVER_STORAGE.NOW_REQUIRED", { name });
        }
        if (rule === "never") {
          notify("SERVER_STORAGE.NOW_REFUSED");
        }
      },
      (error: unknown) => {
        notifyFailure(error, "CHANGE.NOT_SAVED");
      },
    );
  };
  return (
    <>
      <SettingLine title={ALWAYS_SENT.name} detail={ALWAYS_SENT.detail}>
        <span className="text-intro-muted">Always</span>
      </SettingLine>
      {SENT_KINDS.map((sentKind) =>
        connection.copiesConversations === false &&
        CONVERSATION_KINDS.has(sentKind.kind) ? (
          <SettingLine
            key={sentKind.kind}
            title={sentKind.name}
            detail="This server keeps no conversations."
          >
            <span className="text-intro-muted">Not sent</span>
          </SettingLine>
        ) : (
          <SentKindLine
            key={sentKind.kind}
            sentKind={sentKind}
            sent={sent}
            disabled={!manages || !sent.isOffered}
            onChange={(rule) => {
              if (rule === "required") {
                const opener = document.activeElement;
                setAsked({
                  sentKind,
                  opener: opener instanceof HTMLElement ? opener : null,
                });
                return;
              }
              change(sentKind, rule);
            }}
          />
        ),
      )}
      <SettingNote>
        {sent.isOffered
          ? manages
            ? "Members see your choice in their own settings, with a lock. Personal tasks are never sent, whatever you require."
            : "Personal tasks are never sent, whatever is required."
          : MESSAGES["SERVER_STORAGE.RULES_TOO_OLD"].text}
      </SettingNote>
      {asked !== null && (
        <ConfirmDialog
          title={`Require ${asked.sentKind.name.toLowerCase()}?`}
          description={`Every member's app starts sending it now, without a choice. What members already have is sent too${asked.sentKind.kind === "documents" ? ", except the documents of archived tasks that were never sent" : ""}.`}
          confirmLabel="Require"
          variant="default"
          focus={{
            opener: asked.opener,
            moveOn: () => asked.opener?.focus(),
          }}
          onClose={() => {
            setAsked(null);
          }}
          onConfirm={() => {
            change(asked.sentKind, "required");
          }}
        />
      )}
    </>
  );
}

export function SentSection({ connection, sent, manages }: SentSectionProps) {
  return (
    <SettingGroup title="What members send">
      {sent.isPending ? (
        <LoadingIndicator />
      ) : sent.data === undefined ? (
        <SectionProblem
          error={sent.error}
          connection={connection}
          retrying={sent.isFetching}
          onRetry={() => {
            void sent.refetch();
          }}
        />
      ) : (
        <SentKindLines
          connection={connection}
          sent={sent.data}
          manages={manages}
        />
      )}
    </SettingGroup>
  );
}
