import { type ReactNode, useEffect, useRef, useState } from "react";

import { useChangeSpaceAccount } from "~/api/agent-account.mutations";
import { useAccountsOfAgent } from "~/api/agent-account.queries";
import { useAgentNames } from "~/api/agent.queries";
import { AccountQuestionDialog } from "~/components/app-shell/account-question-dialog";
import { useNamedSpaces } from "~/hooks/use-named-spaces";
import { hasAccountToChoose, spaceIdOf } from "~/lib/agent-accounts";
import { focusedElement } from "~/lib/focused-element";
import type { Space } from "~/lib/in-space";
import { notifySaveRefused } from "~/lib/notify";

type AccountPlace = { agent: string; space: Space };

type AccountQuestion = AccountPlace & {
  confirmLabel: string;
  onChosen: () => void;
  onGivenUp: () => void;
};

type Asked = AccountQuestion & { opener: HTMLElement | null };

type AskAccount = {
  missesAccount: (place: AccountPlace) => boolean;
  ask: (question: AccountQuestion) => void;
  dialog: ReactNode;
};

function notifyNotChosen(error: unknown): void {
  notifySaveRefused(error);
}

export function useAccountQuestion(): AskAccount {
  const accountsOf = useAccountsOfAgent();
  const agentNameOf = useAgentNames();
  const spaces = useNamedSpaces();
  const { mutateAsync: change } = useChangeSpaceAccount(notifyNotChosen);
  const [asked, setAsked] = useState<Asked | null>(null);
  const open = useRef<Asked | null>(null);
  useEffect(
    () => () => {
      open.current?.onGivenUp();
      open.current = null;
    },
    [],
  );
  const show = (question: Asked | null): void => {
    open.current = question;
    setAsked(question);
  };
  const overview = asked === null ? null : accountsOf(asked.agent);
  return {
    missesAccount: ({ agent, space }) =>
      hasAccountToChoose(accountsOf(agent), space),
    ask: (question) => {
      show({ ...question, opener: focusedElement() });
    },
    dialog:
      asked === null || overview === null ? null : (
        <AccountQuestionDialog
          agent={{ id: asked.agent, name: agentNameOf(asked.agent) }}
          overview={overview}
          space={
            spaces.find(({ space }) => space === asked.space)?.name ??
            "this organization"
          }
          confirmLabel={asked.confirmLabel}
          opener={asked.opener}
          onClose={() => {
            show(null);
          }}
          onCancel={asked.onGivenUp}
          onConfirm={(accountId) => {
            change({
              spaceId: spaceIdOf(asked.space),
              accountId,
              running: "keep",
            }).then(asked.onChosen, asked.onGivenUp);
          }}
        />
      ),
  };
}
