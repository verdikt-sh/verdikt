import type { ToolDetail, ToolTrusted } from "@repo/sdk";
import { useState } from "react";

import { useTrustTriggerTool } from "~/api/automation.mutations";
import { useToolToTrust } from "~/api/tool.queries";
import { ChangedFilesLine } from "~/components/changed-files-line";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { ScriptQuestionDialog } from "~/components/script-question-dialog";
import { authorOf, ScriptToTrustCard } from "~/components/script-to-trust-card";
import type { TriggerToolRef } from "~/features/automations/lib/trigger-draft";
import { formatNames } from "~/lib/format";
import { type MessageCode, MESSAGES } from "~/lib/messages";
import { LOADS_OUTSIDE, shownApproval } from "~/lib/tool-approval";

type TriggerToolTrustProps = {
  tool: TriggerToolRef;
  open: boolean;
  trustLabel?: string;
  onOpenChange: (open: boolean) => void;
  onTrusted?: (() => void) | undefined;
};

const REFUSALS = {
  changed: "TRIGGER.TRUST_CHANGED",
  missing: "TRIGGER.TOOL_GONE",
  "not-personal": "TRIGGER.TRUST_NOT_PERSONAL",
} as const satisfies Record<
  Exclude<ToolTrusted["outcome"], "trusted">,
  MessageCode
>;

function whatItGets(tool: ToolDetail | null): string {
  const secrets = tool?.secrets ?? [];
  const given = secrets.length === 0 ? "" : `, with ${formatNames(secrets)}`;
  return `It runs again and again as you${given}, while Verdikt is open.`;
}

function ScriptShown({ tool }: { tool: ToolDetail }) {
  const { content, diff, loadsOutside } = tool.approval;
  return (
    <>
      <ChangedFilesLine script={tool.script} diff={diff} />
      <ScriptToTrustCard
        script={tool.script}
        trust={tool.trust}
        content={shownApproval(content)}
        diff={diff}
        end={authorOf(tool)}
        className="max-h-80"
      />
      {loadsOutside && <p className="mt-2 text-note-muted">{LOADS_OUTSIDE}</p>}
    </>
  );
}

function TrustQuestion({
  tool: ref,
  trustLabel = "Trust",
  onOpenChange,
  onTrusted,
}: Omit<TriggerToolTrustProps, "open">) {
  const { tool, loading, failed, reread } = useToolToTrust(ref);
  const trust = useTrustTriggerTool();
  const [refusal, setRefusal] = useState<MessageCode | null>(null);
  const isGone = !loading && !failed && tool === null;
  const said = isGone ? "TRIGGER.TOOL_GONE" : refusal;
  const close = (): void => {
    onOpenChange(false);
  };

  const trustShown = (): void => {
    if (tool === null) {
      return;
    }
    setRefusal(null);
    trust.mutate(
      { ...ref, fingerprint: tool.approval.fingerprint },
      {
        onSuccess: ({ outcome }) => {
          if (outcome !== "trusted") {
            setRefusal(REFUSALS[outcome]);
            return;
          }
          close();
          onTrusted?.();
        },
        onError: () => {
          setRefusal("TRIGGER.TRUST_FAILED");
        },
      },
    );
  };
  const retry = {
    label: MESSAGES["TRIGGER.SCRIPT_NOT_LOADED"].action,
    onClick: reread,
  };

  return (
    <ScriptQuestionDialog
      title={
        tool?.trust === "changed"
          ? "Trust this change?"
          : "Let Verdikt run this tool by itself?"
      }
      description={whatItGets(tool)}
      safe={{ label: "Cancel", onClick: close }}
      other={failed ? retry : undefined}
      trust={
        isGone || failed
          ? null
          : {
              label: trustLabel,
              onClick: trustShown,
              disabled: tool === null || trust.isPending,
            }
      }
    >
      <div className="min-h-0 overflow-y-auto px-5">
        {loading && <LoadingIndicator />}
        {failed && (
          <ErrorLine
            id="trigger-tool-not-read"
            text={MESSAGES["TRIGGER.SCRIPT_NOT_LOADED"].text}
          />
        )}
        {tool !== null && <ScriptShown tool={tool} />}
        {said !== null && (
          <div className={tool === null ? undefined : "mt-3"}>
            <ErrorLine id="trigger-tool-refused" text={MESSAGES[said].text} />
          </div>
        )}
      </div>
    </ScriptQuestionDialog>
  );
}

export function TriggerToolTrust({ open, ...question }: TriggerToolTrustProps) {
  return open ? <TrustQuestion {...question} /> : null;
}
