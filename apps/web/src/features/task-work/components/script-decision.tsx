import type { ScriptRun } from "@repo/sdk";
import { useEffect, useEffectEvent } from "react";

import { LoadingIndicator } from "~/components/loading-indicator";
import {
  type DeclinedCode,
  ScriptNotRun,
} from "~/features/task-work/components/script-not-run";
import { ScriptTrustDialog } from "~/features/task-work/components/script-trust-dialog";
import type { ScriptActions } from "~/features/task-work/hooks/use-script-actions";

type ScriptDecisionProps = {
  run: ScriptRun;
  readAt: number;
  actions: ScriptActions;
  declined?: DeclinedCode;
};

export function ScriptDecision({
  run,
  readAt,
  actions,
  declined,
}: ScriptDecisionProps) {
  const { question } = run.state;
  if (actions.answered === "trusted") {
    return <LoadingIndicator />;
  }
  if (run.state.status !== "waiting" || actions.answered === "declined") {
    return (
      <ScriptNotRun
        run={run}
        declined={declined}
        waiting={false}
        reviewing={actions.runningAgain}
        onReview={actions.runAgain}
      />
    );
  }
  if (question === null) {
    return <ReadAgain key={readAt} onReadAgain={actions.runAgain} />;
  }
  return (
    <>
      <ScriptNotRun
        run={run}
        declined={declined}
        waiting
        reviewing={actions.runningAgain}
        onReview={actions.runAgain}
      />
      <ScriptTrustDialog
        run={run}
        question={question}
        onTrust={() => {
          actions.trust(question.fingerprint);
        }}
        onDecline={actions.decline}
      />
    </>
  );
}

function ReadAgain({ onReadAgain }: { onReadAgain: () => void }) {
  const readAgain = useEffectEvent(onReadAgain);
  useEffect(() => {
    readAgain();
  }, []);
  return <LoadingIndicator />;
}
