import type { StartCheck } from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { usePrepareStep, useTrustStep } from "~/api/flow.mutations";
import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import { notifyFailure } from "~/lib/notify";
import { startsWithQuestion } from "~/lib/start-check";

export type StepTrust = {
  reviewing: boolean;
  review: () => void;
  dialog: ReactNode;
};

function notStarted(error: unknown): void {
  notifyFailure(error, "FLOW_STEP.NOT_REVIEWED");
}

export function useStepTrust(
  sessionId: string,
  onTrusted: () => void,
): StepTrust {
  const prepare = usePrepareStep();
  const trust = useTrustStep();
  const [check, setCheck] = useState<StartCheck | null>(null);

  const asked = async (): Promise<void> => {
    const next = await prepare.mutateAsync({ sessionId });
    if (startsWithQuestion(next)) {
      setCheck(next);
    } else {
      onTrusted();
    }
  };

  const trusted = async ({ questions }: StartCheck): Promise<void> => {
    if (questions.length > 0) {
      await trust.mutateAsync({ sessionId, questions });
    }
    onTrusted();
  };

  const closed = (): void => {
    setCheck(null);
  };

  return {
    reviewing: prepare.isPending || trust.isPending || check !== null,
    review: () => {
      asked().catch(notStarted);
    },
    dialog:
      check === null ? null : (
        <FlowScriptsTrustDialog
          check={check}
          onTrust={() => {
            closed();
            trusted(check).catch(notStarted);
          }}
          onCancel={closed}
          signingIn={null}
          onSignIn={closed}
        />
      ),
  };
}
