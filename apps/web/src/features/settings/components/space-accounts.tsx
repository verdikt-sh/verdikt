import type { Agent } from "@repo/sdk";
import type {
  AgentAccount,
  AgentAccountOverview,
  SpaceChangeFacts,
} from "@repo/sdk/agent-account";
import { useState } from "react";

import {
  useChangeSpaceAccount,
  useSpaceChangeFacts,
} from "~/api/agent-account.mutations";
import { useAccountsOfAgent } from "~/api/agent-account.queries";
import {
  ChangeAccountDialog,
  type RunningChoice,
} from "~/features/settings/components/change-account-dialog";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SpaceAccountLine } from "~/features/settings/components/space-account-line";
import { SPACE_ACCOUNT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { type NamedSpace, useNamedSpaces } from "~/hooks/use-named-spaces";
import {
  accountName,
  accountOfSpace,
  hasSeveralAccounts,
  listedAccounts,
  spaceIdOf,
} from "~/lib/agent-accounts";
import { notify, notifyFailure, notifySaveRefused } from "~/lib/notify";

type Change = {
  named: NamedSpace;
  account: AgentAccount;
  opener: HTMLElement | null;
};

type Asked = Change & { facts: SpaceChangeFacts | null };

function notifyNotChanged(error: unknown): void {
  notifySaveRefused(error);
}

export function SpaceAccounts({ agent }: { agent: Agent }) {
  const overview = useAccountsOfAgent()(agent.id);
  return hasSeveralAccounts(overview) ? (
    <SpaceAccountList agent={agent} overview={overview} />
  ) : null;
}

function SpaceAccountList({
  agent,
  overview,
}: {
  agent: Agent;
  overview: AgentAccountOverview;
}) {
  const spaces = useNamedSpaces();
  const { mutate: readFacts } = useSpaceChangeFacts();
  const { mutate: change } = useChangeSpaceAccount(notifyNotChanged);
  const [asked, setAsked] = useState<Asked | null>(null);
  const accounts = listedAccounts(overview);

  function apply({ named, account }: Change, running: RunningChoice): void {
    setAsked(null);
    change({
      spaceId: spaceIdOf(named.space),
      accountId: account.id,
      running,
    });
  }

  function pick(picked: Change): void {
    const { named, account } = picked;
    setAsked({ ...picked, facts: null });
    readFacts(
      { spaceId: spaceIdOf(named.space), accountId: account.id },
      {
        onSuccess: (facts) => {
          if (facts.running > facts.inFlowRuns) {
            setAsked({ ...picked, facts });
            return;
          }
          apply(picked, "keep");
          if (facts.inFlowRuns > 0) {
            notify("ACCOUNT.SPACE_CHANGED", {
              space: named.name,
              email: accountName(account),
            });
          }
        },
        onError: (error) => {
          setAsked(null);
          notifyFailure(error, "CHANGE.NOT_SAVED");
        },
      },
    );
  }

  return (
    <SettingGroup
      setting={SPACE_ACCOUNT_SETTINGS["space-accounts"]}
      note={`its ${agent.shortLabel} sessions start with it`}
    >
      <ul
        aria-label="Account of each space"
        className="divide-y divide-border/60"
      >
        {spaces.map((named) => (
          <SpaceAccountLine
            key={spaceIdOf(named.space)}
            agentName={agent.shortLabel}
            named={named}
            accounts={accounts}
            shown={
              asked !== null && asked.named.space === named.space
                ? asked.account
                : accountOfSpace(overview, named.space)
            }
            onPick={(account, opener) => {
              pick({ named, account, opener });
            }}
          />
        ))}
      </ul>
      {asked !== null && asked.facts !== null && (
        <ChangeAccountDialog
          space={asked.named.name}
          account={accountName(asked.account)}
          facts={asked.facts}
          opener={asked.opener}
          onClose={() => {
            setAsked(null);
          }}
          onConfirm={(running) => {
            apply(asked, running);
          }}
        />
      )}
    </SettingGroup>
  );
}
