import type { RunAgainInput, StartCheck, StepTarget } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { type ReactNode, useRef, useState } from "react";

import {
  useSignInSettledAgain,
  usePrepareRunAgain,
  useRunFlowAgain,
  useSignInServerAgain,
  useTrustRunAgain,
} from "~/api/flow.mutations";
import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import { useGoOnFromHere } from "~/hooks/use-go-on-to";
import { notify, notifyFailure } from "~/lib/notify";
import { openOutside } from "~/lib/open-outside";
import {
  startsWithQuestion,
  toolsAskedOf,
  unsignedServersOf,
  withoutTheTools,
} from "~/lib/start-check";

export type RunAgain = {
  starting: boolean;
  start: (input: RunAgainInput, onStarted: () => void) => void;
  dialog: ReactNode;
};

type Again = {
  input: RunAgainInput;
  onStarted: () => void;
  goOnTo: (target: StepTarget | null) => void;
  leftOut: string[];
};

type Check = { stillAsked: () => boolean; changedMeanwhile: boolean };

type Asked = { again: Again; check: StartCheck; changedMeanwhile: boolean };

function notStarted(error: unknown): void {
  notifyFailure(error, "FLOW.RUN_NOT_STARTED_AGAIN");
}

export function useRunAgainFrom(taskId: string): RunAgain {
  const prepare = usePrepareRunAgain();
  const trust = useTrustRunAgain();
  const signIn = useSignInServerAgain();
  const settle = useSignInSettledAgain();
  const runAgain = useRunFlowAgain();
  const goOnFromHere = useGoOnFromHere();
  const [asked, setAskedState] = useState<Asked | null>(null);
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

  const read = async ({ input, leftOut }: Again): Promise<StartCheck> =>
    withoutTheTools(await prepare.mutateAsync(input), leftOut);

  const go = async (again: Again): Promise<void> => {
    const { input, onStarted, goOnTo, leftOut } = again;
    try {
      const { target } = await runAgain.mutateAsync({
        ...input,
        withoutTools: leftOut,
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
    const { questions } = check;
    const tools = toolsAskedOf(check);
    const sent = questions.length + tools.length;
    const { trusted: approved } =
      sent === 0
        ? { trusted: 0 }
        : await trust.mutateAsync({
            ...again.input,
            questions,
            tools: tools.map(({ name, fingerprint }) => ({
              name,
              fingerprint,
            })),
          });
    const changedMeanwhile = approved < sent;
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

  return {
    starting: working || asked !== null,
    start: (input, onStarted) => {
      const goOnTo = goOnFromHere(taskId);
      alone(() =>
        checked(
          { input, onStarted, goOnTo, leftOut: [] },
          { stillAsked: () => true, changedMeanwhile: false },
        ),
      );
    },
    dialog:
      asked === null ? null : (
        <FlowScriptsTrustDialog
          check={asked.check}
          changedMeanwhile={asked.changedMeanwhile}
          onTrust={() => {
            answered(asked);
          }}
          onStartWithoutTools={() => {
            const leftOut = [
              ...asked.again.leftOut,
              ...toolsAskedOf(asked.check).map(({ name }) => name),
            ];
            answered({
              ...asked,
              again: { ...asked.again, leftOut },
              check: withoutTheTools(asked.check, leftOut),
            });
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
