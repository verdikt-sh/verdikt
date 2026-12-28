import { useAccountsOfAgent } from "~/api/agent-account.queries";
import { AccountLabel } from "~/components/app-shell/account-label";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { useShownSpace } from "~/hooks/use-current-organisation";
import type { Space } from "~/lib/in-space";

type LaunchAccountProps = { agents: readonly string[]; space?: Space };

export function LaunchAccount({ agents, space }: LaunchAccountProps) {
  const { current } = useShownSpace();
  const accountsOf = useAccountsOfAgent();
  const agent = agents.find((one) => accountsOf(one) !== null);
  return agent === undefined ? null : (
    <HeaderPortal slot="actions">
      <AccountLabel
        agent={agent}
        space={space === undefined ? current : space}
      />
    </HeaderPortal>
  );
}
