import type { Agent } from "@repo/sdk";
import type {
  AgentAccount,
  AgentAccountOverview,
} from "@repo/sdk/agent-account";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";

import { useRemoveAccount } from "~/api/agent-account.mutations";
import {
  useAccountsOfAgent,
  useAgentAccounts,
} from "~/api/agent-account.queries";
import { AccountSignInRow } from "~/components/account-sign-in-row";
import type { ConfirmFocus } from "~/components/confirm-dialog";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import { AccountRow } from "~/features/settings/components/account-row";
import { RemoveAccountDialog } from "~/features/settings/components/remove-account-dialog";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { useNeighbourFocus } from "~/features/settings/hooks/use-neighbour-focus";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { NEW_ACCOUNT } from "~/hooks/use-account-sign-ins";
import { useNamedSpaces } from "~/hooks/use-named-spaces";
import { useSignInAccount } from "~/hooks/use-sign-in-account";
import {
  accountName,
  accountOfSpace,
  listedAccounts,
  runningOn,
} from "~/lib/agent-accounts";
import { MESSAGES } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";

type AccountLineProps = {
  account: AgentAccount;
  actionsRef: (button: HTMLButtonElement | null) => void;
  onRemove: () => void;
};

type Removing = {
  account: AgentAccount;
  focus: ConfirmFocus;
  stepRuns: boolean;
};

type RemovalProps = {
  overview: AgentAccountOverview;
  removing: Removing;
  onClose: () => void;
  onConfirm: () => void;
};

const NO_ACCOUNTS: AgentAccount[] = [];

function isStepRunning(error: unknown): boolean {
  return exceptionCodeOf(error) === "AGENT_ACCOUNT.PLAYS_FLOW_STEP";
}

function notifyNotRemoved(error: unknown): void {
  if (!isStepRunning(error)) {
    notifySaveRefused(error);
  }
}

export function AgentAccounts({ agent }: { agent: Agent }) {
  const { failed } = useAgentAccounts();
  const overview = useAccountsOfAgent()(agent.id);
  const { signIn: adding, ...addition } = useSignInAccount({
    key: NEW_ACCOUNT,
    agent: agent.id,
  });
  const [removing, setRemoving] = useState<Removing | null>(null);
  const { mutate: remove } = useRemoveAccount(notifyNotRemoved);
  const add = useRef<HTMLButtonElement>(null);
  const accounts = overview === null ? NO_ACCOUNTS : listedAccounts(overview);
  const focus = useNeighbourFocus(accounts);
  const locked = overview === null || adding !== null;
  return (
    <SettingGroup
      setting={AGENT_SETTINGS["agent-accounts"]}
      note={`of ${agent.label}, kept on this device`}
      action={
        <Button
          ref={add}
          variant="outline"
          size="sm"
          aria-disabled={locked}
          onClick={() => {
            if (!locked) {
              addition.onBegin();
            }
          }}
        >
          <Plus aria-hidden="true" />
          Add account
        </Button>
      }
    >
      {overview === null && !failed && <LoadingIndicator />}
      {failed && (
        <SettingNote>{MESSAGES["ACCOUNT.NOT_LOADED"].text}</SettingNote>
      )}
      {overview !== null && (
        <ul
          aria-label={`${agent.shortLabel} accounts`}
          className="divide-y divide-border/60"
        >
          {accounts.map((account) => (
            <li key={account.id}>
              <AccountLine
                account={account}
                actionsRef={focus.keep(account)}
                onRemove={() => {
                  setRemoving({
                    account,
                    stepRuns: false,
                    focus: {
                      opener: focus.buttonOf(account),
                      moveOn: () => {
                        focus.moveOn(account, add.current);
                      },
                    },
                  });
                }}
              />
            </li>
          ))}
          {adding !== null && (
            <li key={NEW_ACCOUNT}>
              <AccountSignInRow
                title="New account"
                signIn={adding}
                {...addition}
                onCancel={() => {
                  addition.onCancel();
                  add.current?.focus();
                }}
              />
            </li>
          )}
        </ul>
      )}
      {removing !== null && overview !== null && (
        <Removal
          overview={overview}
          removing={removing}
          onClose={() => {
            setRemoving(null);
          }}
          onConfirm={() => {
            remove(
              { accountId: removing.account.id },
              {
                onError: (error) => {
                  if (isStepRunning(error)) {
                    setRemoving({ ...removing, stepRuns: true });
                  }
                },
              },
            );
          }}
        />
      )}
    </SettingGroup>
  );
}

function AccountLine({ account, actionsRef, onRemove }: AccountLineProps) {
  const { signIn, ...actions } = useSignInAccount({
    key: account.id,
    agent: account.provider,
  });
  if (signIn !== null) {
    return (
      <AccountSignInRow
        title={accountName(account)}
        signIn={signIn}
        {...actions}
      />
    );
  }
  return (
    <AccountRow
      account={account}
      actionsRef={actionsRef}
      onSignIn={actions.onBegin}
      onRemove={onRemove}
    />
  );
}

function Removal({
  overview,
  removing: { account, focus, stepRuns },
  onClose,
  onConfirm,
}: RemovalProps) {
  const spaces = useNamedSpaces();
  const [left, another] = listedAccounts(overview).filter(
    ({ id }) => id !== account.id,
  );
  return (
    <RemoveAccountDialog
      name={accountName(account)}
      facts={{
        spaces: spaces
          .filter(
            ({ space }) => accountOfSpace(overview, space)?.id === account.id,
          )
          .map(({ name }) => name),
        onlyLeft:
          left === undefined || another !== undefined
            ? null
            : accountName(left),
        running: runningOn(overview, account.id),
        stepRuns,
      }}
      focus={focus}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
