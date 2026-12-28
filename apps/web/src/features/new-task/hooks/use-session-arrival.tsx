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
  askedAfter,
  askToolsNow,
  NO_ANSWERS,
  startsWithQuestion,
  trustedBy,
  trustedCountOf,
  unsignedServersOf,
  withoutToolsNow,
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
    { arrival, answers }: Departure,
    isHere: () => boolean,
  ): Promise<boolean> => {
    if (arrival.asks === null || !isHere()) {
      return false;
    }
    const read = await prepare.mutateAsync(arrival.asks).catch(() => null);
    if (!isHere() || read === null) {
      return false;
    }
    const check = askedAfter(read, answers);
    if (!startsWithQuestion(check)) {
      return false;
    }
    setAsked({ check, arrival, answers, changedMeanwhile: true });
    return true;
  };

  const sendThenOpen = async (departure: Departure): Promise<void> => {
    const { arrival, answers } = departure;
    const { at, send, refused } = arrival;
    const sent = await send(answers).catch(async (error: unknown) => {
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
    { arrival, answers }: Departure,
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
      !(await asksAgain({ arrival: again, answers }, isHere))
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
    const { arrival, answers } = departure;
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
    send(answers).then(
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
    { arrival, answers }: Departure,
    {
      asks,
      changedMeanwhile,
    }: { asks: PrepareFlowInput; changedMeanwhile: boolean },
  ): Promise<void> => {
    const check = askedAfter(await prepare.mutateAsync(asks), answers);
    if (left.current) {
      arrival.refused.restore();
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival, answers, changedMeanwhile });
      return;
    }
    await begin({ arrival, answers }, check);
  };

  const launch = (arrival: SessionArrival): void => {
    if (arrival.asks === null) {
      void openThenSend({ arrival, answers: NO_ANSWERS }, "session-page");
      return;
    }
    if (!hold(arrival)) {
      arrival.refused.restore();
      return;
    }
    askedFirst(
      { arrival, answers: NO_ANSWERS },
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
    const { space, agents, refused } = arrival;
    const missing = agents.filter((agent) =>
      account.missesAccount({ agent, space }),
    );
    if (missing.length === 0) {
      launch(arrival);
      return;
    }
    if (!hold(arrival)) {
      refused.restore();
      return;
    }
    const askFor = ([agent, ...others]: readonly string[]): void => {
      if (agent === undefined) {
        release(arrival);
        launch(arrival);
        return;
      }
      account.ask({
        agent,
        space,
        confirmLabel: "Launch",
        onChosen: () => {
          askFor(others);
        },
        onGivenUp: () => {
          release(arrival);
          refused.restore();
        },
      });
    };
    askFor(missing);
  };

  const trusted = async ({
    check,
    arrival,
    answers,
  }: StartQuestion): Promise<void> => {
    if (arrival.asks === null) {
      return;
    }
    const sent = trustedBy(check);
    const count = trustedCountOf(sent);
    const { trusted: approved } =
      count === 0
        ? { trusted: 0 }
        : await trust.mutateAsync({ ...arrival.asks, ...sent });
    if (left.current) {
      arrival.refused.restore();
      return;
    }
    const changedMeanwhile = approved < count;
    const toAskAgain = changedMeanwhile || unsignedServersOf(check).length > 0;
    await (toAskAgain
      ? askedFirst(
          { arrival, answers },
          { asks: arrival.asks, changedMeanwhile },
        )
      : begin({ arrival, answers }, check));
  };

  const signedIn = async (
    { arrival, answers }: StartQuestion,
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
    const check = askedAfter(await prepare.mutateAsync(arrival.asks), answers);
    if (shownQuestion()?.arrival !== arrival) {
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ check, arrival, answers, changedMeanwhile: false });
      return;
    }
    setAsked(null);
    await begin({ arrival, answers }, check);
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
            const answers = withoutToolsNow(asked.answers, asked.check);
            answered({
              ...asked,
              answers,
              check: askedAfter(asked.check, answers),
            });
          }}
          onAskForTools={() => {
            const answers = askToolsNow(asked.answers, asked.check);
            const check = askedAfter(asked.check, answers);
            const next = { ...asked, answers, check };
            if (startsWithQuestion(check)) {
              setAsked(next);
            } else {
              answered(next);
            }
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
