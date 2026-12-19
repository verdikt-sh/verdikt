import type { PrepareFlowInput, StartCheck, StepTarget } from "@repo/sdk";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { usePrepareFlow, useTrustFlowScripts } from "~/api/flow.mutations";
import {
  FlowScriptsTrustDialog,
  unfoundSecrets,
} from "~/components/flow-scripts-trust-dialog";
import type { MessageCode } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

type SessionArrival = {
  at: { taskId: string; sessionId: string };
  flow: PrepareFlowInput | null;
  send: () => Promise<{ flowStep: StepTarget | null }>;
  refused: { code: MessageCode; restore: () => void; back: () => void };
};

type Asked = { check: StartCheck; arrival: SessionArrival };

type Arrive = {
  arrive: (arrival: SessionArrival) => void;
  dialog: ReactNode;
};

function startsWithQuestion(check: StartCheck): boolean {
  return (
    check.refused !== null ||
    check.missing.length > 0 ||
    unfoundSecrets(check).length > 0 ||
    check.questions.length > 0
  );
}

function failed({ refused }: SessionArrival, error: unknown): void {
  refused.restore();
  notifyFailure(error, refused.code);
}

export function useSessionArrival(): Arrive {
  const navigate = useNavigate();
  const router = useRouter();
  const prepare = usePrepareFlow();
  const trust = useTrustFlowScripts();
  const [asked, setAsked] = useState<Asked | null>(null);

  const openLanding = async ({
    at: { taskId, sessionId },
    flowStep,
    replace,
  }: {
    at: SessionArrival["at"];
    flowStep: StepTarget | null;
    replace: boolean;
  }): Promise<void> => {
    if (flowStep?.kind === "step") {
      await navigate({
        to: "/tasks/$taskId/runs/$runId/steps/$seq",
        params: { taskId, runId: flowStep.runId, seq: String(flowStep.seq) },
        replace,
      });
      return;
    }
    await navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId, sessionId: flowStep?.sessionId ?? sessionId },
      replace,
    });
  };

  const sendThenOpen = async ({ at, send }: SessionArrival): Promise<void> => {
    const { flowStep } = await send();
    await openLanding({ at, flowStep, replace: false });
  };

  const openThenSend = ({ at, send, refused }: SessionArrival): void => {
    const sessionPage = {
      to: "/tasks/$taskId/sessions/$sessionId",
      params: at,
    } as const;
    const stillThere = (): boolean =>
      router.latestLocation.pathname ===
      router.buildLocation(sessionPage).pathname;
    send().then(
      ({ flowStep }) => {
        if (flowStep !== null && stillThere()) {
          void openLanding({ at, flowStep, replace: true });
        }
      },
      (error: unknown) => {
        refused.restore();
        notifyFailure(error, refused.code);
        if (stillThere()) {
          refused.back();
        }
      },
    );
    void navigate(sessionPage);
  };

  const flowArrival = async (
    arrival: SessionArrival,
    flow: PrepareFlowInput,
  ): Promise<void> => {
    const check = await prepare.mutateAsync(flow);
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival });
      return;
    }
    await sendThenOpen(arrival);
  };

  const arrive = (arrival: SessionArrival): void => {
    if (arrival.flow === null) {
      openThenSend(arrival);
      return;
    }
    flowArrival(arrival, arrival.flow).catch((error: unknown) => {
      failed(arrival, error);
    });
  };

  const trusted = async ({ check, arrival }: Asked): Promise<void> => {
    if (arrival.flow === null) {
      return;
    }
    await trust.mutateAsync({ ...arrival.flow, questions: check.questions });
    await sendThenOpen(arrival);
  };

  return {
    arrive,
    dialog:
      asked === null ? null : (
        <FlowScriptsTrustDialog
          check={asked.check}
          onTrust={() => {
            setAsked(null);
            trusted(asked).catch((error: unknown) => {
              failed(asked.arrival, error);
            });
          }}
          onCancel={() => {
            setAsked(null);
            asked.arrival.refused.restore();
          }}
          onAddSecret={() => {
            setAsked(null);
            asked.arrival.refused.restore();
          }}
        />
      ),
  };
}
