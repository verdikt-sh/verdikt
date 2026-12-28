import type { AgentAccount } from "@repo/sdk/agent-account";
import { useId } from "react";

import { useAccountAgentName } from "~/api/agent.queries";
import { OrganisationTile } from "~/components/organisation-tile";
import { PersonalTile } from "~/components/personal-tile";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
} from "~/components/ui/select";
import type { NamedSpace } from "~/hooks/use-named-spaces";
import { accountName, planOf } from "~/lib/agent-accounts";

type SpaceAccountLineProps = {
  named: NamedSpace;
  accounts: readonly AgentAccount[];
  shown: AgentAccount | null;
  onPick: (account: AgentAccount, opener: HTMLElement | null) => void;
};

function detailOf(account: AgentAccount): string {
  return [planOf(account), account.state === "signed-out" ? "signed out" : null]
    .filter((part) => part !== null)
    .join(" · ");
}

function shownText(shown: AgentAccount | null): string {
  if (shown === null) {
    return "none yet";
  }
  return shown.state === "signed-out"
    ? `${accountName(shown)}, signed out`
    : accountName(shown);
}

export function SpaceAccountLine({
  named: { space, name },
  accounts,
  shown,
  onPick,
}: SpaceAccountLineProps) {
  const id = useId();
  const agentName = useAccountAgentName();
  return (
    <li className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 py-2">
      <span className="flex min-w-0 flex-[1_1_10rem] items-center gap-2">
        {space === null ? <PersonalTile /> : <OrganisationTile name={name} />}
        <span title={name} className="truncate text-item">
          {name}
        </span>
      </span>
      <Select
        value={shown?.id ?? ""}
        onValueChange={(accountId) => {
          const picked = accounts.find((account) => account.id === accountId);
          if (picked !== undefined) {
            onPick(picked, document.getElementById(id));
          }
        }}
      >
        <SelectTrigger
          id={id}
          size="sm"
          className="w-58 max-w-full"
          aria-label={`${agentName} account of ${name}: ${shownText(shown)}`}
        >
          <span className="min-w-0 flex-1 truncate text-left text-row">
            {shown === null ? (
              <span className="text-muted-foreground">Choose an account…</span>
            ) : (
              accountName(shown)
            )}
          </span>
          {shown?.state === "signed-out" && (
            <span
              title="Signed out"
              className="size-1.5 shrink-0 rounded-full bg-warning"
            />
          )}
        </SelectTrigger>
        <SelectContent position="popper" align="end" className="w-72">
          <SelectGroup>
            {accounts.map((account) => {
              const detail = detailOf(account);
              return (
                <SelectItem
                  key={account.id}
                  value={account.id}
                  textValue={accountName(account)}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-item">
                      {accountName(account)}
                    </span>
                    {detail !== "" && (
                      <span className="block text-item-detail-muted">
                        {detail}
                      </span>
                    )}
                  </span>
                </SelectItem>
              );
            })}
          </SelectGroup>
        </SelectContent>
      </Select>
    </li>
  );
}
