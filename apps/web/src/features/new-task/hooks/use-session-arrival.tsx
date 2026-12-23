import type { PrepareFlowInput, StartCheck, StepTarget } from "@repo/sdk";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";

import {
  useFlowSignInSettled,
  usePrepareFlow,
  useSignInFlowServer,
  useTrustFlowScripts,
} from "~/api/flow.mutations";
import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import type { MessageCode } from "~/lib/messages";
import { notify, notifyFailure } from "~/lib/notify";
import { openOutside } from "~/lib/open-outside";
import { startsWithQuestion, unsignedServersOf } from "~/lib/start-check";

type SessionArrival = {
  at: { taskId: string; sessionId: string };
  flow: PrepareFlowInput | null;
  send: () => Promise<{ flowStep: StepTarget | null }>;
  refused: { code: MessageCode; restore: () => void; back: () => void };
};

type Asked = { check: StartCheck; arrival: SessionArrival };

type Arrive = {
  arrive: (arrival: SessionArrival) => void;
  starting: boolean;
  dialog: ReactNode;
};

export function useSessionArrival(): Arrive {
  const navigate = useNavigate();
  const router = useRouter();
  const prepare = usePrepareFlow();
  const trust = useTrustFlowScripts();
  const signIn = useSignInFlowServer();
  const settle = useFlowSignInSettled();
  const [asked, setAskedState] = useState<Asked | null>(null);
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const shown = useRef<Asked | null>(null);
  const underWay = useRef<SessionArrival | null>(null);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const setAsked = (next: Asked | null): void => {
    shown.current = next;
    setAskedState(next);
  };

  const failed = ({ refused }: SessionArrival, error: unknown): void => {
    refused.restore();
    if (!left.current) {
      notifyFailure(error, refused.code);
    }
  };

  const over = (arrival: SessionArrival): void => {
    if (underWay.current === arrival && shown.current === null) {
      underWay.current = null;
      setStarting(false);
    }
  };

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

  const sendThenOpen = async ({
    at,
    send,
    refused,
  }: SessionArrival): Promise<void> => {
    const sent = await send().catch((error: unknown) => {
      refused.restore();
      notifyFailure(error, refused.code);
      return null;
    });
    if (sent !== null) {
      await openLanding({ at, flowStep: sent.flowStep, replace: false });
    }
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
    if (left.current) {
      arrival.refused.restore();
      return;
    }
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
    if (underWay.current !== null) {
      arrival.refused.restore();
      return;
    }
    underWay.current = arrival;
    setStarting(true);
    flowArrival(arrival, arrival.flow)
      .catch((error: unknown) => {
        failed(arrival, error);
      })
      .finally(() => {
        over(arrival);
      });
  };

  const trusted = async ({ check, arrival }: Asked): Promise<void> => {
    if (arrival.flow === null) {
      return;
    }
    if (check.questions.length > 0) {
      await trust.mutateAsync({ ...arrival.flow, questions: check.questions });
    }
    if (left.current) {
      arrival.refused.restore();
      return;
    }
    await (unsignedServersOf(check).length > 0
      ? flowArrival(arrival, arrival.flow)
      : sendThenOpen(arrival));
  };

  const signedIn = async (
    { arrival }: Asked,
    server: string,
  ): Promise<void> => {
    if (arrival.flow === null) {
      return;
    }
    const at = { ...arrival.flow, server };
    const start = await signIn.mutateAsync(at);
    if (start.state === "unavailable") {
      notify("FLOW_START.SIGN_IN_UNAVAILABLE");
      return;
    }
    if (start.url !== null) {
      openOutside(start.url);
      await settle.mutateAsync(at);
    }
    const check = await prepare.mutateAsync(arrival.flow);
    if (shown.current?.arrival !== arrival) {
      return;
    }
    if (left.current) {
      arrival.refused.restore();
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival });
      return;
    }
    setAsked(null);
    await sendThenOpen(arrival);
  };

  const dropped = ({ arrival }: Asked): void => {
    setAsked(null);
    over(arrival);
    arrival.refused.restore();
  };

  return {
    arrive,
    starting,
    dialog:
      asked === null ? null : (
        <FlowScriptsTrustDialog
          check={asked.check}
          onTrust={() => {
            setAsked(null);
            trusted(asked)
              .catch((error: unknown) => {
                failed(asked.arrival, error);
              })
              .finally(() => {
                over(asked.arrival);
              });
          }}
          onCancel={() => {
            dropped(asked);
          }}
          signingIn={signingIn}
          onSignIn={(server) => {
            setSigningIn(server);
            signedIn(asked, server)
              .catch((error: unknown) => {
                if (left.current) {
                  asked.arrival.refused.restore();
                  return;
                }
                notifyFailure(error, "FLOW_START.SIGN_IN_NOT_OPENED");
              })
              .finally(() => {
                setSigningIn(null);
                over(asked.arrival);
              });
          }}
        />
      ),
  };
}
