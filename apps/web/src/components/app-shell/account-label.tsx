import type {
  AgentAccount,
  AgentAccountOverview,
} from "@repo/sdk/agent-account";
import { Link } from "@tanstack/react-router";

import { useAgentAccounts } from "~/api/agent-account.queries";
import { useAccountAgentName, useAgent } from "~/api/agent.queries";
import { AgentIcon } from "~/components/agent-icon";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useSpaceName } from "~/hooks/use-named-spaces";
import {
  accountById,
  accountName,
  accountOfSession,
  accountOfSpace,
  hasSeveralAccounts,
  NO_ACCOUNT_YET,
} from "~/lib/agent-accounts";
import { ACCOUNT_AGENT } from "~/lib/agents";
import type { Space } from "~/lib/in-space";
import { SPACE_ACCOUNTS_ID } from "~/lib/settings-section";

type AccountLabelProps = { space: Space; sessionId?: string };

type Shown = {
  account: AgentAccount | null;
  next: AgentAccount | null;
  kept: boolean;
};

type LabelProps = AccountLabelProps & { overview: AgentAccountOverview };

function shownIn(
  overview: AgentAccountOverview,
  { space, sessionId }: AccountLabelProps,
): Shown {
  const ofSpace = accountOfSpace(overview, space);
  const session =
    sessionId === undefined ? null : accountOfSession(overview, sessionId);
  const next =
    session === null ? ofSpace : accountById(overview, session.nextAccountId);
  return {
    account: accountById(overview, session?.accountId ?? null) ?? next,
    next,
    kept: next !== null && next.id !== ofSpace?.id,
  };
}

function hintOf({ account, next, kept }: Shown, space: string): string {
  if (account === null) {
    return `Verdikt asks at the first launch in ${space}.`;
  }
  if (account.id === next?.id) {
    return kept
      ? "This session keeps this account."
      : `${space} uses this account. Change it in Settings.`;
  }
  return `Started with this account. Next start: ${next === null ? "Verdikt asks which one" : accountName(next)}.`;
}

export function AccountLabel(props: AccountLabelProps) {
  const { overview } = useAgentAccounts();
  return hasSeveralAccounts(overview) ? (
    <Label {...props} overview={overview} />
  ) : null;
}

function Label({ overview, ...place }: LabelProps) {
  const space = useSpaceName(place.space);
  const agentName = useAccountAgentName();
  const icon = useAgent(ACCOUNT_AGENT)?.icon ?? null;
  const shown = shownIn(overview, place);
  const { account } = shown;
  const name = account === null ? NO_ACCOUNT_YET : accountName(account);
  const signedOut = account?.state === "signed-out";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button asChild variant="ghost-muted" size="prompt-choice">
          <Link
            to="/settings/agents"
            hash={SPACE_ACCOUNTS_ID}
            aria-label={`${agentName} account: ${name}${signedOut ? ", signed out" : ""}`}
          >
            <AgentIcon path={icon} className="size-3" />
            <span className="hidden max-w-72 truncate @md/header:inline">
              {name}
            </span>
            {signedOut && (
              <>
                <span className="hidden shrink-0 text-warning @md/header:inline">
                  · signed out
                </span>
                <span className="size-1.5 shrink-0 rounded-full bg-warning @md/header:hidden" />
              </>
            )}
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{hintOf(shown, space)}</TooltipContent>
    </Tooltip>
  );
}
