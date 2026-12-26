import type { RunAgainInput, StartCheck, StepTarget } from "@repo/sdk";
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
import { startsWithQuestion, unsignedServersOf } from "~/lib/start-check";

export type RunAgain = {
  starting: boolean;
  start: (input: RunAgainInput, onStarted: () => void) => void;
  dialog: ReactNode;
};

type Again = {
  input: RunAgainInput;
  onStarted: () => void;
  goOnTo: (target: StepTarget | null) => void;
};

type StillAsked = () => boolean;

type Asked = { again: Again; check: StartCheck };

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

  const go = async ({ input, onStarted, goOnTo }: Again): Promise<void> => {
    const { target } = await runAgain.mutateAsync(input);
    onStarted();
    goOnTo(target);
  };

  const checked = async (
    again: Again,
    stillAsked: StillAsked,
  ): Promise<void> => {
    const check = await prepare.mutateAsync(again.input);
    if (!stillAsked()) {
      return;
    }
    if (startsWithQuestion(check)) {
      setAsked({ again, check });
      return;
    }
    setAsked(null);
    await go(again);
  };

  const trusted = async ({ check, again }: Asked): Promise<void> => {
    if (check.questions.length > 0) {
      await trust.mutateAsync({ ...again.input, questions: check.questions });
    }
    await (unsignedServersOf(check).length > 0
      ? checked(again, () => true)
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
              checked(
                question.again,
                () => shown.current?.again === question.again,
              ),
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

  const closed = (): void => {
    setAsked(null);
  };

  return {
    starting: working || asked !== null,
    start: (input, onStarted) => {
      const goOnTo = goOnFromHere(taskId);
      alone(() => checked({ input, onStarted, goOnTo }, () => true));
    },
    dialog:
      asked === null ? null : (
        <FlowScriptsTrustDialog
          check={asked.check}
          onTrust={() => {
            alone(async () => {
              setAsked(null);
              await trusted(asked);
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
