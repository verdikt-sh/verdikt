import type { SuggestAnswer } from "@repo/sdk";
import { useState } from "react";

import { ScriptCardHead } from "~/components/script-card-head";
import { ScriptLines } from "~/components/script-lines";
import { ScriptQuestionDialog } from "~/components/script-question-dialog";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { MESSAGES } from "~/lib/messages";

type Untrusted = Extract<SuggestAnswer, { kind: "untrusted" }>;

const DESCRIPTIONS = {
  new: "Verdikt has never run this script. It runs on this device, with your rights, to propose values for this input.",
  changed:
    "This script changed since you trusted it. It runs on this device, with your rights, to propose values for this input.",
} as const satisfies Record<Untrusted["reason"], string>;

function TrustSuggestDialog({
  answer,
  onTrust,
  onClose,
}: {
  answer: Untrusted;
  onTrust: () => void;
  onClose: () => void;
}) {
  return (
    <ScriptQuestionDialog
      title={
        <>
          Let{" "}
          <span className="font-mono text-section-title">{answer.script}</span>{" "}
          propose values?
        </>
      }
      description={DESCRIPTIONS[answer.reason]}
      safe={{ label: "Don't run", onClick: onClose }}
      trust={{
        label: "Trust and run",
        onClick: () => {
          onTrust();
          onClose();
        },
      }}
    >
      <Card tone="code" size="list" className="mx-5 max-h-72 min-h-0">
        <ScriptCardHead name={answer.script} diff={null} />
        <ScriptLines
          label={answer.script}
          content={answer.content}
          diff={null}
        />
      </Card>
    </ScriptQuestionDialog>
  );
}

export function SuggestNote({
  answer,
  onTrust,
}: {
  answer: SuggestAnswer | null;
  onTrust: (fingerprint: string) => void;
}) {
  const [reading, setReading] = useState(false);
  if (answer?.kind === "failed" && answer.reason !== "superseded") {
    return (
      <p className="text-detail-muted">
        {MESSAGES["FLOW_SUGGEST.FAILED"].text}
      </p>
    );
  }
  if (answer?.kind !== "untrusted") {
    return null;
  }
  return (
    <p className="flex items-center gap-1 text-detail-muted">
      <span>
        <span className="font-mono">{answer.script}</span> can propose values
        once you trust it.
      </span>
      <Button
        variant="inline-link"
        size="inline"
        onClick={() => {
          setReading(true);
        }}
      >
        Read it
      </Button>
      {reading && (
        <TrustSuggestDialog
          answer={answer}
          onTrust={() => {
            onTrust(answer.fingerprint);
          }}
          onClose={() => {
            setReading(false);
          }}
        />
      )}
    </p>
  );
}
