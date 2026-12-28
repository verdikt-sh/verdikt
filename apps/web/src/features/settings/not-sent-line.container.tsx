import { useSyncUnsent } from "~/api/unsent.queries";
import { NotSentLine } from "~/features/settings/components/not-sent-line";
import { useOrganizationSync } from "~/features/settings/hooks/use-organization-sync";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { unsentSummary } from "~/lib/unsent-item";

export function NotSentLineContainer() {
  const { count, trouble } = useSyncUnsent();
  const { connection } = useCurrentConnection();
  const { waiting } = useOrganizationSync();
  const offline = useShownUnreachable(connection?.link ?? null);
  return connection === null || count === 0 ? null : (
    <NotSentLine {...unsentSummary({ count, waiting, trouble, offline })} />
  );
}
