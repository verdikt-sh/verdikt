import type { Session, Task } from "@repo/sdk";
import type {
  AgentAccountOverview,
  SessionAccount,
} from "@repo/sdk/agent-account";
import type { ReactNode } from "react";

import { useAgentAccounts } from "~/api/agent-account.queries";
import {
  AccountChoiceBar,
  NotChosenBar,
  SignedOutBar,
} from "~/features/task-work/components/session-account-bar";
import { useAccountQuestion } from "~/hooks/use-account-question";
import {
  accountById,
  accountOfSession,
  accountOfSpace,
} from "~/lib/agent-accounts";
import type { Space } from "~/lib/in-space";

type SessionAccountBars = {
  waiting: ReactNode;
  choice: ReactNode;
  dialog: ReactNode;
  askThen: (resume: () => void) => void;
};

type WaitingFacts = {
  overview: AgentAccountOverview;
  kept: SessionAccount;
  space: Space;
  onChoose: () => void;
};

const nothing = (): void => undefined;

function waitingBarOf({
  overview,
  kept,
  space,
  onChoose,
}: WaitingFacts): ReactNode {
  if (kept.waiting === null) {
    return null;
  }
  const account =
    accountById(overview, kept.nextAccountId) ??
    accountOfSpace(overview, space);
  return kept.waiting === "signed-out" && account !== null ? (
    <SignedOutBar account={account} />
  ) : (
    <NotChosenBar space={space} onChoose={onChoose} />
  );
}

export function useSessionAccountBars({
  task: { orgId: space },
  session,
}: {
  task: Task;
  session: Session;
}): SessionAccountBars {
  const { overview } = useAgentAccounts();
  const question = useAccountQuestion();
  const askThen = (onChosen: () => void): void => {
    question.ask({
      space,
      confirmLabel: "Resume",
      onChosen,
      onGivenUp: nothing,
    });
  };
  const kept =
    overview === null || session.state === "off"
      ? null
      : accountOfSession(overview, session.id);
  return {
    dialog: question.dialog,
    askThen: (resume) => {
      if (question.missesAccount(space)) {
        askThen(resume);
      } else {
        resume();
      }
    },
    waiting:
      overview === null || kept === null
        ? null
        : waitingBarOf({
            overview,
            kept,
            space,
            onChoose: () => {
              askThen(nothing);
            },
          }),
    choice:
      overview === null || !kept?.choice ? null : (
        <AccountChoiceBar
          overview={overview}
          sessionId={session.id}
          choice={kept.choice}
          replying={session.state === "on" && session.status === "working"}
        />
      ),
  };
}
