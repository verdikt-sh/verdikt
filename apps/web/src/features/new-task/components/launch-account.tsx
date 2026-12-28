import { useAccountsOfAgent } from "~/api/agent-account.queries";
import { AccountLabel } from "~/components/app-shell/account-label";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { hasSeveralAccounts } from "~/lib/agent-accounts";
import type { Space } from "~/lib/in-space";

type LaunchAccountProps = { agents: readonly string[]; space?: Space };

export function LaunchAccount({ agents, space }: LaunchAccountProps) {
  const { current } = useShownSpace();
  const accountsOf = useAccountsOfAgent();
  const shown = agents.filter((agent) => hasSeveralAccounts(accountsOf(agent)));
  return shown.length === 0 ? null : (
    <HeaderPortal slot="actions">
      {shown.map((agent) => (
        <AccountLabel
          key={agent}
          agent={agent}
          space={space === undefined ? current : space}
        />
      ))}
    </HeaderPortal>
  );
}
