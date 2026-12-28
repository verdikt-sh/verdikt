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
import {
  SpaceAccountChoice,
  SpaceAccountLine,
} from "~/features/settings/components/space-account-line";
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

type AgentWithAccounts = { agent: Agent; overview: AgentAccountOverview };

type Asked = Change & { facts: SpaceChangeFacts | null };

function notifyNotChanged(error: unknown): void {
  notifySaveRefused(error);
}

export function SpaceAccounts({ agents }: { agents: readonly Agent[] }) {
  const accountsOf = useAccountsOfAgent();
  const shared = agents.flatMap((agent): AgentWithAccounts[] => {
    const overview = accountsOf(agent.id);
    return hasSeveralAccounts(overview) ? [{ agent, overview }] : [];
  });
  return shared.length === 0 ? null : <SpaceAccountList shared={shared} />;
}

function noteOf(shared: readonly AgentWithAccounts[]): string {
  const [only, another] = shared;
  return only === undefined || another !== undefined
    ? "its sessions start with it, for each agent"
    : `its ${only.agent.shortLabel} sessions start with it`;
}

function SpaceAccountList({
  shared,
}: {
  shared: readonly AgentWithAccounts[];
}) {
  const spaces = useNamedSpaces();
  const { mutate: readFacts } = useSpaceChangeFacts();
  const { mutate: change } = useChangeSpaceAccount(notifyNotChanged);
  const [asked, setAsked] = useState<Asked | null>(null);
  const shownIn = (
    { agent, overview }: AgentWithAccounts,
    { space }: NamedSpace,
  ): AgentAccount | null =>
    asked?.named.space === space && asked.account.provider === agent.id
      ? asked.account
      : accountOfSpace(overview, space);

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
      note={noteOf(shared)}
    >
      <ul
        aria-label="Account of each space"
        className="divide-y divide-border/60"
      >
        {spaces.map((named) => (
          <SpaceAccountLine key={spaceIdOf(named.space)} named={named}>
            {shared.map((one) => (
              <SpaceAccountChoice
                key={one.agent.id}
                agent={one.agent}
                space={named.name}
                accounts={listedAccounts(one.overview)}
                shown={shownIn(one, named)}
                onPick={(account, opener) => {
                  pick({ named, account, opener });
                }}
              />
            ))}
          </SpaceAccountLine>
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
