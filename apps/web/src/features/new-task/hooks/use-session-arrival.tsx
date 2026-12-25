import type { PrepareFlowInput, StartCheck, StepTarget } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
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
  asks: PrepareFlowInput | null;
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
      shown.current?.arrival.refused.restore();
      shown.current = null;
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

  const asksAgain = async (arrival: SessionArrival): Promise<boolean> => {
    if (arrival.asks === null || left.current) {
      return false;
    }
    const check = await prepare.mutateAsync(arrival.asks).catch(() => null);
    if (left.current || check === null || !startsWithQuestion(check)) {
      return false;
    }
    setAsked({ check, arrival });
    return true;
  };

  const sendThenOpen = async (arrival: SessionArrival): Promise<void> => {
    const { at, send, refused } = arrival;
    const sent = await send().catch(async (error: unknown) => {
      if (
        exceptionCodeOf(error) === "FLOW_START.NOT_TRUSTED" &&
        (await asksAgain(arrival))
      ) {
        return null;
      }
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

  const begin = async (
    arrival: SessionArrival,
    { flow }: StartCheck,
  ): Promise<void> => {
    if (flow === null) {
      openThenSend(arrival);
      return;
    }
    await sendThenOpen(arrival);
  };

  const askedFirst = async (
    arrival: SessionArrival,
    asks: PrepareFlowInput,
  ): Promise<void> => {
    const check = await prepare.mutateAsync(asks);
    if (left.current) {
      arrival.refused.restore();
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival });
      return;
    }
    await begin(arrival, check);
  };

  const arrive = (arrival: SessionArrival): void => {
    if (arrival.asks === null) {
      openThenSend(arrival);
      return;
    }
    if (underWay.current !== null) {
      arrival.refused.restore();
      return;
    }
    underWay.current = arrival;
    setStarting(true);
    askedFirst(arrival, arrival.asks)
      .catch((error: unknown) => {
        failed(arrival, error);
      })
      .finally(() => {
        over(arrival);
      });
  };

  const trusted = async ({ check, arrival }: Asked): Promise<void> => {
    if (arrival.asks === null) {
      return;
    }
    const { questions } = check;
    const { trusted: approved } =
      questions.length === 0
        ? { trusted: 0 }
        : await trust.mutateAsync({ ...arrival.asks, questions });
    if (left.current) {
      arrival.refused.restore();
      return;
    }
    const toAskAgain =
      approved < questions.length || unsignedServersOf(check).length > 0;
    await (toAskAgain
      ? askedFirst(arrival, arrival.asks)
      : begin(arrival, check));
  };

  const signedIn = async (
    { arrival }: Asked,
    server: string,
  ): Promise<void> => {
    if (arrival.asks === null) {
      return;
    }
    const at = { ...arrival.asks, server };
    const start = await signIn.mutateAsync(at);
    if (shown.current?.arrival !== arrival) {
      return;
    }
    if (start.state === "unavailable") {
      notify("FLOW_START.SIGN_IN_UNAVAILABLE");
      return;
    }
    if (start.url !== null) {
      openOutside(start.url);
      await settle.mutateAsync(at);
    }
    const check = await prepare.mutateAsync(arrival.asks);
    if (shown.current?.arrival !== arrival) {
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival });
      return;
    }
    setAsked(null);
    await begin(arrival, check);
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
                if (!left.current) {
                  notifyFailure(error, "FLOW_START.SIGN_IN_NOT_OPENED");
                }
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
