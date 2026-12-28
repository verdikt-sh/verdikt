import { AccountLabel } from "~/components/app-shell/account-label";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { useShownSpace } from "~/hooks/use-current-organisation";

export function LaunchAccount({ agent }: { agent: string }) {
  const { current } = useShownSpace();
  return (
    <HeaderPortal slot="actions">
      <AccountLabel agent={agent} space={current} />
    </HeaderPortal>
  );
}
