import type { Agent } from "@repo/sdk";
import type { AgentAccount } from "@repo/sdk/agent-account";
import { type ReactNode, useId } from "react";

import { AgentIcon } from "~/components/agent-icon";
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

type SpaceAccountLineProps = { named: NamedSpace; children: ReactNode };

type SpaceAccountChoiceProps = {
  agent: Agent;
  space: string;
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
  children,
}: SpaceAccountLineProps) {
  return (
    <li className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 py-2">
      <span className="flex min-w-0 flex-[1_1_10rem] items-center gap-2">
        {space === null ? <PersonalTile /> : <OrganisationTile name={name} />}
        <span title={name} className="truncate text-item">
          {name}
        </span>
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {children}
      </div>
    </li>
  );
}

export function SpaceAccountChoice({
  agent,
  space,
  accounts,
  shown,
  onPick,
}: SpaceAccountChoiceProps) {
  const id = useId();
  return (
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
        aria-label={`${agent.shortLabel} account of ${space}: ${shownText(shown)}`}
      >
        <AgentIcon
          path={agent.icon}
          className="size-3.5 shrink-0 text-muted-foreground"
        />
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
  );
}
