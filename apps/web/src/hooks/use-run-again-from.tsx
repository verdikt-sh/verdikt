import type {
  RunAgainInput,
  RunAgainView,
  StartCheck,
  StepTarget,
} from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { type ReactNode, useRef, useState } from "react";

import {
  useSignInSettledAgain,
  usePrepareRunAgain,
  useRunFlowAgain,
  useSignInServerAgain,
  useTrustRunAgain,
} from "~/api/flow.mutations";
import { RunAgainLabelDialog } from "~/components/app-shell/run-again-label-dialog";
import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import { useGoOnFromHere } from "~/hooks/use-go-on-to";
import { useNewTaskRequestActions } from "~/hooks/use-new-task-request";
import { notify, notifyFailure } from "~/lib/notify";
import { openOutside } from "~/lib/open-outside";
import { againInNewTaskOf, keepsSteps } from "~/lib/run-again";
import {
  askedAfter,
  askToolsNow,
  NO_ANSWERS,
  type StartAnswers,
  startsWithQuestion,
  trustedBy,
  trustedCountOf,
  unsignedServersOf,
  withoutToolsNow,
} from "~/lib/start-check";

type AgainAsked = { view: RunAgainView; onStarted: () => void };

export type RunAgain = {
  starting: boolean;
  start: (input: RunAgainInput, asked: AgainAsked) => void;
  dialog: ReactNode;
};

type Again = {
  input: RunAgainInput;
  onStarted: () => void;
  goOnTo: (target: StepTarget | null) => void;
  answers: StartAnswers;
};

type Labelled = { again: Again; view: RunAgainView };

type Check = { stillAsked: () => boolean; changedMeanwhile: boolean };

type Asked = { again: Again; check: StartCheck; changedMeanwhile: boolean };

function notStarted(error: unknown): void {
  notifyFailure(error, "FLOW.RUN_NOT_STARTED_AGAIN");
}

function answeredWith(asked: Asked, answers: StartAnswers): Asked {
  return {
    ...asked,
    again: { ...asked.again, answers },
    check: askedAfter(asked.check, answers),
  };
}

export function useRunAgainFrom(taskId: string): RunAgain {
  const prepare = usePrepareRunAgain();
  const trust = useTrustRunAgain();
  const signIn = useSignInServerAgain();
  const settle = useSignInSettledAgain();
  const runAgain = useRunFlowAgain();
  const goOnFromHere = useGoOnFromHere();
  const [asked, setAskedState] = useState<Asked | null>(null);
  const [labelled, setLabelled] = useState<Labelled | null>(null);
  const { ask: askNewTask } = useNewTaskRequestActions();
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const shown = useRef<Asked | null>(null);
  const underWay = useRef(false);
  const setAsked = (next: Asked | null): void => {
    shown.current = next;
    setAskedState(next);
  };

  const alone = (work: () => Promise<void>): void => {
    if (underWay.current) {
      return;
    }
    underWay.current = true;
    setWorking(true);
    work()
      .catch(notStarted)
      .finally(() => {
        underWay.current = false;
        setWorking(false);
      });
  };

  const read = async ({ input, answers }: Again): Promise<StartCheck> =>
    askedAfter(await prepare.mutateAsync(input), answers);

  const go = async (again: Again): Promise<void> => {
    const { input, onStarted, goOnTo, answers } = again;
    try {
      const { target } = await runAgain.mutateAsync({
        ...input,
        ...answers,
      });
      onStarted();
      goOnTo(target);
    } catch (error) {
      const check =
        exceptionCodeOf(error) === "FLOW_START.NOT_TRUSTED"
          ? await read(again).catch(() => null)
          : null;
      if (check === null || !startsWithQuestion(check)) {
        throw error;
      }
      setAsked({ again, check, changedMeanwhile: true });
    }
  };

  const checked = async (
    again: Again,
    { stillAsked, changedMeanwhile }: Check,
  ): Promise<void> => {
    const check = await read(again);
    if (!stillAsked()) {
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ again, check, changedMeanwhile });
      return;
    }
    setAsked(null);
    await go(again);
  };

  const trusted = async ({ check, again }: Asked): Promise<void> => {
    const sent = trustedBy(check);
    const count = trustedCountOf(sent);
    const { trusted: approved } =
      count === 0
        ? { trusted: 0 }
        : await trust.mutateAsync({ ...again.input, ...sent });
    const changedMeanwhile = approved < count;
    await (changedMeanwhile || unsignedServersOf(check).length > 0
      ? checked(again, { stillAsked: () => true, changedMeanwhile })
      : go(again));
  };

  const signedIn = async (
    { again }: Asked,
    server: string,
  ): Promise<boolean> => {
    const at = { ...again.input, server };
    const start = await signIn.mutateAsync(at);
    if (start.state === "unavailable") {
      notify("FLOW_START.SIGN_IN_UNAVAILABLE");
      return false;
    }
    if (start.url !== null) {
      openOutside(start.url);
      await settle.mutateAsync(at);
    }
    return shown.current?.again === again;
  };

  const signingInTo = (question: Asked, server: string): void => {
    setSigningIn(server);
    signedIn(question, server)
      .then(
        (stillAsked) => {
          if (stillAsked) {
            alone(() =>
              checked(question.again, {
                stillAsked: () => shown.current?.again === question.again,
                changedMeanwhile: false,
              }),
            );
          }
        },
        (error: unknown) => {
          notifyFailure(error, "FLOW_START.SIGN_IN_NOT_OPENED");
        },
      )
      .finally(() => {
        setSigningIn(null);
      });
  };

  const answered = (question: Asked): void => {
    alone(async () => {
      setAsked(null);
      await trusted(question);
    });
  };

  const closed = (): void => {
    setAsked(null);
  };

  const begin = (again: Again): void => {
    alone(() =>
      checked(again, { stillAsked: () => true, changedMeanwhile: false }),
    );
  };

  const labelQuestion =
    labelled === null ? null : (
      <RunAgainLabelDialog
        view={labelled.view}
        keeps={keepsSteps(labelled.view, labelled.again.input.ab)}
        onClose={() => {
          setLabelled(null);
        }}
        onRunAgain={() => {
          begin(labelled.again);
        }}
        onNewTask={() => {
          const { again, view } = labelled;
          again.onStarted();
          askNewTask({
            taskId,
            flowId: view.flowId,
            token: `/${view.flowName}`,
            start: againInNewTaskOf(view, again.input.ab),
          });
        }}
      />
    );

  return {
    starting: working || asked !== null || labelled !== null,
    start: (input, { view, onStarted }) => {
      const goOnTo = goOnFromHere(taskId);
      const again = { input, onStarted, goOnTo, answers: NO_ANSWERS };
      if (view.otherLabels.length > 0) {
        setLabelled({ again, view });
      } else {
        begin(again);
      }
    },
    dialog:
      asked === null ? (
        labelQuestion
      ) : (
        <FlowScriptsTrustDialog
          check={asked.check}
          changedMeanwhile={asked.changedMeanwhile}
          onTrust={() => {
            answered(asked);
          }}
          onStartWithoutTools={() => {
            answered(
              answeredWith(
                asked,
                withoutToolsNow(asked.again.answers, asked.check),
              ),
            );
          }}
          onAskForTools={() => {
            const next = answeredWith(
              asked,
              askToolsNow(asked.again.answers, asked.check),
            );
            if (startsWithQuestion(next.check)) {
              setAsked(next);
            } else {
              answered(next);
            }
          }}
          onCancel={closed}
          signingIn={signingIn}
          onSignIn={(server) => {
            signingInTo(asked, server);
          }}
        />
      ),
  };
}
