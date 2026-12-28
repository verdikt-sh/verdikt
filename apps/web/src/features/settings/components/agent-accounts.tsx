import type { Agent } from "@repo/sdk";
import type {
  AgentAccount,
  AgentAccountOverview,
} from "@repo/sdk/agent-account";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { type ReactNode, type RefObject, useRef, useState } from "react";

import { useRemoveAccount } from "~/api/agent-account.mutations";
import { useAgentAccounts } from "~/api/agent-account.queries";
import { AccountSignInRow } from "~/components/account-sign-in-row";
import { AgentIcon } from "~/components/agent-icon";
import type { ConfirmFocus } from "~/components/confirm-dialog";
import { LoadingIndicator } from "~/components/loading-indicator";
import { AccountRow } from "~/features/settings/components/account-row";
import { AddAccount } from "~/features/settings/components/add-account";
import { RemoveAccountDialog } from "~/features/settings/components/remove-account-dialog";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { useNeighbourFocus } from "~/features/settings/hooks/use-neighbour-focus";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { newAccountKeyOf } from "~/hooks/use-account-sign-ins";
import { useNamedSpaces } from "~/hooks/use-named-spaces";
import { useSignInAccount } from "~/hooks/use-sign-in-account";
import {
  accountName,
  accountOfSpace,
  accountsOfAgent,
  listedAccounts,
  runningOn,
} from "~/lib/agent-accounts";
import { MESSAGES } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";

type AccountListProps = {
  agent: Agent;
  namesAgent: boolean;
  overview: AgentAccountOverview;
  add: RefObject<HTMLButtonElement | null>;
};

type AccountLineProps = {
  account: AgentAccount;
  agent: string | null;
  icon: ReactNode;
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

function isStepRunning(error: unknown): boolean {
  return exceptionCodeOf(error) === "AGENT_ACCOUNT.PLAYS_FLOW_STEP";
}

function notifyNotRemoved(error: unknown): void {
  if (!isStepRunning(error)) {
    notifySaveRefused(error);
  }
}

export function AgentAccounts({ agents }: { agents: readonly Agent[] }) {
  const { overview, failed } = useAgentAccounts();
  const add = useRef<HTMLButtonElement>(null);
  return (
    <SettingGroup
      setting={AGENT_SETTINGS["agent-accounts"]}
      note="kept on this device"
      action={<AddAccount agents={agents} buttonRef={add} />}
    >
      {overview === null && !failed && <LoadingIndicator />}
      {failed && (
        <SettingNote>{MESSAGES["ACCOUNT.NOT_LOADED"].text}</SettingNote>
      )}
      {overview !== null && (
        <div className="divide-y divide-border/60">
          {agents.map((agent) => (
            <AccountList
              key={agent.id}
              agent={agent}
              namesAgent={agents.length > 1}
              overview={accountsOfAgent(overview, agent.id)}
              add={add}
            />
          ))}
        </div>
      )}
    </SettingGroup>
  );
}

function AccountList({ agent, namesAgent, overview, add }: AccountListProps) {
  const { signIn: adding, ...addition } = useSignInAccount({
    key: newAccountKeyOf(agent.id),
    agent: agent.id,
  });
  const [removing, setRemoving] = useState<Removing | null>(null);
  const { mutate: remove } = useRemoveAccount(notifyNotRemoved);
  const accounts = listedAccounts(overview);
  const focus = useNeighbourFocus(accounts);
  const icon = (
    <AgentIcon
      path={agent.icon}
      className="size-4 shrink-0 text-muted-foreground"
    />
  );
  return (
    <>
      <ul
        aria-label={`${agent.shortLabel} accounts`}
        className="divide-y divide-border/60"
      >
        {accounts.map((account) => (
          <li key={account.id}>
            <AccountLine
              account={account}
              agent={namesAgent ? agent.shortLabel : null}
              icon={icon}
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
          <li>
            <AccountSignInRow
              title={`New ${agent.shortLabel} account`}
              icon={icon}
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
      {removing !== null && (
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
    </>
  );
}

function AccountLine({
  account,
  agent,
  icon,
  actionsRef,
  onRemove,
}: AccountLineProps) {
  const { signIn, ...actions } = useSignInAccount({
    key: account.id,
    agent: account.provider,
  });
  if (signIn !== null) {
    return (
      <AccountSignInRow
        title={accountName(account)}
        icon={icon}
        signIn={signIn}
        {...actions}
      />
    );
  }
  return (
    <AccountRow
      account={account}
      agent={agent}
      icon={icon}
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
