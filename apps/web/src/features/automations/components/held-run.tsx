import type { OccurrenceDetail } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, MessageSquare } from "lucide-react";
import { useState } from "react";

import { useApproveRun, useSkipRun } from "~/api/automation.mutations";
import { ChangeCounts } from "~/components/change-counts";
import { FlowTrustCards } from "~/components/flow-trust-cards";
import { ScriptLines } from "~/components/script-lines";
import { Button, buttonVariants } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  type HeldAbout,
  heldWords,
  remedyOf,
} from "~/features/automations/lib/held-words";
import { flowTrustNoteOf, whyFlowAsked } from "~/lib/flow-trust-text";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { LOADS_OUTSIDE, shownApproval } from "~/lib/tool-approval";

type ToApprove = Pick<
  OccurrenceDetail["questions"][number],
  "script" | "diff" | "content"
>;

type HeldRunProps = {
  id: string;
  automationId: string;
  starting: boolean;
  about: Omit<HeldAbout, "approvedBefore">;
  onSkip: () => void;
};

function ScriptToApprove({ question }: { question: ToApprove }) {
  const { script: path, diff, content } = question;
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center gap-2">
        <p className="min-w-0 truncate font-mono text-note-muted">{path}</p>
        {diff !== null && (
          <ChangeCounts added={diff.added} removed={diff.removed} />
        )}
      </div>
      <Card tone="code" size="list" className="max-h-120">
        <ScriptLines label={path} content={content} diff={diff} />
      </Card>
    </div>
  );
}

function Remedy({
  about,
  automationId,
}: {
  about: HeldAbout;
  automationId: string;
}) {
  const remedy = remedyOf(about);
  if (remedy === null) {
    return null;
  }
  const look = buttonVariants({ variant: "outline", size: "sm" });
  return remedy === "settings" ? (
    <Link to="/settings/secrets" className={look}>
      Open Settings
    </Link>
  ) : (
    <Link
      to="/automations/$automationId/edit"
      params={{ automationId }}
      search={{ fill: about.hold?.secrets[0] }}
      className={look}
    >
      Edit
    </Link>
  );
}

export function HeldRun({
  id,
  automationId,
  starting,
  about: known,
  onSkip,
}: HeldRunProps) {
  const approve = useApproveRun(id);
  const skip = useSkipRun(id);
  const [approvedBefore, setApprovedBefore] = useState(false);
  const about = { ...known, approvedBefore };
  const { questions, tools, flowTrusts } = known;
  const [onlyTrust] = flowTrusts.length === 1 ? flowTrusts : [];
  const { text, detail, action } = heldWords(about);

  const go = (): void => {
    if (starting) {
      return;
    }
    approve.mutate(
      {
        id,
        shown: questions.map(({ root, script, fingerprint }) => ({
          root,
          script,
          fingerprint,
        })),
        shownTools: tools.map(({ name, fingerprint }) => ({
          name,
          fingerprint,
        })),
        shownFlowTrusts: flowTrusts.map(({ flow, fingerprint }) => ({
          flow,
          fingerprint,
        })),
      },
      {
        onSuccess: () => {
          setApprovedBefore(
            questions.length + tools.length + flowTrusts.length > 0,
          );
        },
        onError: (error) => {
          notifyFailure(error, "HELD.NOT_APPROVED");
        },
      },
    );
  };

  const setAside = (): void => {
    skip.mutateAsync({ id }).catch((error: unknown) => {
      notifyFailure(error, "HELD.NOT_SKIPPED");
    });
    onSkip();
  };

  return (
    <section aria-label="What this run waits for" className="mt-7">
      <p role="status" className="flex items-start gap-2 text-row">
        {starting ? (
          <>
            <LoaderCircle
              aria-hidden="true"
              className="mt-0.75 size-3.5 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-pulse!"
            />
            {MESSAGES["HELD.STARTING"].text}
          </>
        ) : (
          <>
            <MessageSquare
              aria-hidden="true"
              className="mt-0.75 size-3.5 shrink-0 text-warning"
            />
            <span className="min-w-0 wrap-anywhere">
              <span className="font-medium">{text}</span> {detail}
            </span>
          </>
        )}
      </p>
      {questions.map((question) => (
        <ScriptToApprove
          key={`${question.root}:${question.script}`}
          question={question}
        />
      ))}
      {tools.map((tool) => (
        <div key={tool.script}>
          <ScriptToApprove
            question={{ ...tool, content: shownApproval(tool.content) }}
          />
          {tool.loadsOutside && (
            <p className="mt-2 text-note-muted">{LOADS_OUTSIDE}</p>
          )}
        </div>
      ))}
      {flowTrusts.length > 0 && (
        <div className="mt-4 flex flex-col gap-3">
          <FlowTrustCards trusts={flowTrusts} />
          <p className="text-note-muted">
            {onlyTrust !== undefined && `${whyFlowAsked(onlyTrust)} `}
            {flowTrustNoteOf(flowTrusts)}
          </p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {!starting && <Remedy about={about} automationId={automationId} />}
        <Button
          variant="outline"
          size="sm"
          disabled={starting}
          onClick={setAside}
        >
          Skip this run
        </Button>
        <Button size="sm" disabled={starting} onClick={go}>
          {action}
        </Button>
      </div>
    </section>
  );
}
