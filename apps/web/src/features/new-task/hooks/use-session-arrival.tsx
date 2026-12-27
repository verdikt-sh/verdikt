import type { PrepareFlowInput, StartCheck, StepTarget } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useQueryClient } from "@tanstack/react-query";
import { linkOptions, useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";

import {
  useFlowSignInSettled,
  usePrepareFlow,
  useSignInFlowServer,
  useTrustFlowScripts,
} from "~/api/flow.mutations";
import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import type { SessionArrival } from "~/features/new-task/lib/session-arrival";
import {
  type StartQuestion,
  useIsLaunchUnderWay,
  useLaunchUnderWayActions,
  useStartQuestion,
} from "~/features/new-task/stores/launch-under-way";
import { useAccountQuestion } from "~/hooks/use-account-question";
import { followInto } from "~/lib/followed-step";
import { notify, notifyFailure } from "~/lib/notify";
import { openOutside } from "~/lib/open-outside";
import { startsWithQuestion, unsignedServersOf } from "~/lib/start-check";
import { stepLink } from "~/lib/step-link";
import { readStepPage } from "~/lib/step-page";

type Arrive = {
  arrive: (arrival: SessionArrival) => void;
  starting: boolean;
  dialog: ReactNode;
};

function landingOf(
  { taskId, sessionId }: SessionArrival["at"],
  flowStep: StepTarget | null,
) {
  return stepLink(taskId, flowStep ?? { kind: "session", sessionId });
}

export function useSessionArrival(): Arrive {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const prepare = usePrepareFlow();
  const trust = useTrustFlowScripts();
  const signIn = useSignInFlowServer();
  const settle = useFlowSignInSettled();
  const asked = useStartQuestion();
  const starting = useIsLaunchUnderWay();
  const account = useAccountQuestion();
  const {
    shown: shownQuestion,
    ask: setAsked,
    hold,
    release,
    leave,
  } = useLaunchUnderWayActions();
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      leave();
    };
  }, [leave]);

  const failed = ({ refused }: SessionArrival, error: unknown): void => {
    refused.restore();
    if (!left.current) {
      notifyFailure(error, refused.code);
    }
  };

  const asksAgain = async (
    arrival: SessionArrival,
    isHere: () => boolean,
  ): Promise<boolean> => {
    if (arrival.asks === null || !isHere()) {
      return false;
    }
    const check = await prepare.mutateAsync(arrival.asks).catch(() => null);
    if (!isHere() || check === null || !startsWithQuestion(check)) {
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
        (await asksAgain(arrival, () => !left.current))
      ) {
        return null;
      }
      refused.restore();
      notifyFailure(error, refused.code);
      return null;
    });
    if (sent !== null) {
      await navigate(landingOf(at, sent.flowStep));
    }
  };

  const comeBack = async (
    arrival: SessionArrival,
    error: unknown,
  ): Promise<void> => {
    const { refused } = arrival;
    if (exceptionCodeOf(error) !== "FLOW_START.NOT_TRUSTED") {
      refused.restore();
      notifyFailure(error, refused.code);
      await refused.back();
      return;
    }
    await refused.back();
    release(arrival);
    const again = { ...arrival };
    const { href } = router.latestLocation;
    const isHere = (): boolean => router.latestLocation.href === href;
    if (!hold(again) || !(await asksAgain(again, isHere))) {
      refused.restore();
      notifyFailure(error, refused.code);
    }
    release(again);
  };

  const openThenSend = async (
    arrival: SessionArrival,
    waitsOn: "session-page" | "task-page",
  ): Promise<void> => {
    const { at, send, refused } = arrival;
    const page =
      waitsOn === "session-page"
        ? landingOf(at, null)
        : linkOptions({ to: "/tasks/$taskId", params: { taskId: at.taskId } });
    const { pathname } = router.buildLocation(page);
    const stillThere = (): boolean =>
      router.latestLocation.pathname === pathname;
    const onAPageOfTheTask = (): boolean =>
      `${router.latestLocation.pathname}/`.startsWith(`/tasks/${at.taskId}/`);
    const goOn = async (flowStep: StepTarget | null): Promise<void> => {
      const landing = landingOf(at, flowStep);
      if (flowStep !== null && stillThere()) {
        await Promise.allSettled([
          router.preloadRoute(landing),
          flowStep.kind === "step"
            ? readStepPage(queryClient, {
                ...flowStep,
                taskId: at.taskId,
                attempt: null,
              })
            : null,
        ]);
      }
      if (stillThere() && router.buildLocation(landing).pathname !== pathname) {
        if (flowStep !== null) {
          followInto(flowStep);
        }
        await navigate({ ...landing, replace: true });
      }
    };
    send().then(
      ({ flowStep }) => goOn(flowStep),
      async (error: unknown) => {
        if (onAPageOfTheTask()) {
          await comeBack(arrival, error);
          return;
        }
        refused.restore();
        notifyFailure(error, refused.code);
      },
    );
    await navigate(page);
  };

  const begin = (
    arrival: SessionArrival,
    { flow }: StartCheck,
  ): Promise<void> => {
    if (flow === null) {
      return openThenSend(arrival, "session-page");
    }
    return arrival.flowWaitsOn === "task-page"
      ? openThenSend(arrival, "task-page")
      : sendThenOpen(arrival);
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

  const launch = (arrival: SessionArrival): void => {
    if (arrival.asks === null) {
      void openThenSend(arrival, "session-page");
      return;
    }
    if (!hold(arrival)) {
      arrival.refused.restore();
      return;
    }
    askedFirst(arrival, arrival.asks)
      .catch((error: unknown) => {
        failed(arrival, error);
      })
      .finally(() => {
        release(arrival);
      });
  };

  const arrive = (arrival: SessionArrival): void => {
    const { space, refused } = arrival;
    if (!account.missesAccount(space)) {
      launch(arrival);
      return;
    }
    if (!hold(arrival)) {
      refused.restore();
      return;
    }
    account.ask({
      space,
      confirmLabel: "Launch",
      onChosen: () => {
        release(arrival);
        launch(arrival);
      },
      onGivenUp: () => {
        release(arrival);
        refused.restore();
      },
    });
  };

  const trusted = async ({ check, arrival }: StartQuestion): Promise<void> => {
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
    { arrival }: StartQuestion,
    server: string,
  ): Promise<void> => {
    if (arrival.asks === null) {
      return;
    }
    const at = { ...arrival.asks, server };
    const start = await signIn.mutateAsync(at);
    if (shownQuestion()?.arrival !== arrival) {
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
    if (shownQuestion()?.arrival !== arrival) {
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival });
      return;
    }
    setAsked(null);
    await begin(arrival, check);
  };

  const dropped = ({ arrival }: StartQuestion): void => {
    setAsked(null);
    release(arrival);
    arrival.refused.restore();
  };

  return {
    arrive,
    starting,
    dialog:
      asked === null ? (
        account.dialog
      ) : (
        <FlowScriptsTrustDialog
          check={asked.check}
          onTrust={() => {
            setAsked(null);
            trusted(asked)
              .catch((error: unknown) => {
                failed(asked.arrival, error);
              })
              .finally(() => {
                release(asked.arrival);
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
                release(asked.arrival);
              });
          }}
        />
      ),
  };
}
