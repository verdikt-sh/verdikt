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
  type Departure,
  type StartQuestion,
  useIsLaunchUnderWay,
  useLaunchUnderWayActions,
  useStartQuestion,
} from "~/features/new-task/stores/launch-under-way";
import { useAccountQuestion } from "~/hooks/use-account-question";
import { followInto } from "~/lib/followed-step";
import { notify, notifyFailure } from "~/lib/notify";
import { openOutside } from "~/lib/open-outside";
import {
  startsWithQuestion,
  toolsAskedOf,
  unsignedServersOf,
  withoutTheTools,
} from "~/lib/start-check";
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
    { arrival, leftOut }: Departure,
    isHere: () => boolean,
  ): Promise<boolean> => {
    if (arrival.asks === null || !isHere()) {
      return false;
    }
    const read = await prepare.mutateAsync(arrival.asks).catch(() => null);
    if (!isHere() || read === null) {
      return false;
    }
    const check = withoutTheTools(read, leftOut);
    if (!startsWithQuestion(check)) {
      return false;
    }
    setAsked({ check, arrival, leftOut, changedMeanwhile: true });
    return true;
  };

  const sendThenOpen = async (departure: Departure): Promise<void> => {
    const { arrival, leftOut } = departure;
    const { at, send, refused } = arrival;
    const sent = await send(leftOut).catch(async (error: unknown) => {
      if (
        exceptionCodeOf(error) === "FLOW_START.NOT_TRUSTED" &&
        (await asksAgain(departure, () => !left.current))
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
    { arrival, leftOut }: Departure,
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
    if (
      !hold(again) ||
      !(await asksAgain({ arrival: again, leftOut }, isHere))
    ) {
      refused.restore();
      notifyFailure(error, refused.code);
    }
    release(again);
  };

  const openThenSend = async (
    departure: Departure,
    waitsOn: "session-page" | "task-page",
  ): Promise<void> => {
    const { arrival, leftOut } = departure;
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
    send(leftOut).then(
      ({ flowStep }) => goOn(flowStep),
      async (error: unknown) => {
        if (onAPageOfTheTask()) {
          await comeBack(departure, error);
          return;
        }
        refused.restore();
        notifyFailure(error, refused.code);
      },
    );
    await navigate(page);
  };

  const begin = (departure: Departure, { flow }: StartCheck): Promise<void> => {
    if (flow === null) {
      return openThenSend(departure, "session-page");
    }
    return departure.arrival.flowWaitsOn === "task-page"
      ? openThenSend(departure, "task-page")
      : sendThenOpen(departure);
  };

  const askedFirst = async (
    { arrival, leftOut }: Departure,
    {
      asks,
      changedMeanwhile,
    }: { asks: PrepareFlowInput; changedMeanwhile: boolean },
  ): Promise<void> => {
    const check = withoutTheTools(await prepare.mutateAsync(asks), leftOut);
    if (left.current) {
      arrival.refused.restore();
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival, leftOut, changedMeanwhile });
      return;
    }
    await begin({ arrival, leftOut }, check);
  };

  const launch = (arrival: SessionArrival): void => {
    if (arrival.asks === null) {
      void openThenSend({ arrival, leftOut: [] }, "session-page");
      return;
    }
    if (!hold(arrival)) {
      arrival.refused.restore();
      return;
    }
    askedFirst(
      { arrival, leftOut: [] },
      { asks: arrival.asks, changedMeanwhile: false },
    )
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

  const trusted = async ({
    check,
    arrival,
    leftOut,
  }: StartQuestion): Promise<void> => {
    if (arrival.asks === null) {
      return;
    }
    const { questions } = check;
    const tools = toolsAskedOf(check);
    const sent = questions.length + tools.length;
    const { trusted: approved } =
      sent === 0
        ? { trusted: 0 }
        : await trust.mutateAsync({
            ...arrival.asks,
            questions,
            tools: tools.map(({ name, fingerprint }) => ({
              name,
              fingerprint,
            })),
          });
    if (left.current) {
      arrival.refused.restore();
      return;
    }
    const changedMeanwhile = approved < sent;
    const toAskAgain = changedMeanwhile || unsignedServersOf(check).length > 0;
    await (toAskAgain
      ? askedFirst(
          { arrival, leftOut },
          { asks: arrival.asks, changedMeanwhile },
        )
      : begin({ arrival, leftOut }, check));
  };

  const signedIn = async (
    { arrival, leftOut }: StartQuestion,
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
    const check = withoutTheTools(
      await prepare.mutateAsync(arrival.asks),
      leftOut,
    );
    if (shownQuestion()?.arrival !== arrival) {
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival, leftOut, changedMeanwhile: false });
      return;
    }
    setAsked(null);
    await begin({ arrival, leftOut }, check);
  };

  const answered = (question: StartQuestion): void => {
    setAsked(null);
    trusted(question)
      .catch((error: unknown) => {
        failed(question.arrival, error);
      })
      .finally(() => {
        release(question.arrival);
      });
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
          changedMeanwhile={asked.changedMeanwhile}
          onTrust={() => {
            answered(asked);
          }}
          onStartWithoutTools={() => {
            const leftOut = [
              ...asked.leftOut,
              ...toolsAskedOf(asked.check).map(({ name }) => name),
            ];
            answered({
              ...asked,
              check: withoutTheTools(asked.check, leftOut),
              leftOut,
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
