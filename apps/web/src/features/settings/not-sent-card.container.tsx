import { useRetriesOfUnsent, useRetryUnsent } from "~/api/unsent.mutations";
import { useSyncUnsent, useUnsentItems } from "~/api/unsent.queries";
import { NotSentCard } from "~/features/settings/components/not-sent-card";
import { useOrganizationSync } from "~/features/settings/hooks/use-organization-sync";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { notifyFailure } from "~/lib/notify";

export function NotSentCardContainer() {
  const { count, trouble } = useSyncUnsent();
  const { connection } = useCurrentConnection();
  const { waiting } = useOrganizationSync();
  const offline = useShownUnreachable(connection?.link ?? null);
  const { items, failed, readAgain } = useUnsentItems();
  const retry = useRetryUnsent();
  const { retrying } = useRetriesOfUnsent()(null);
  if (connection === null || count === 0) {
    return null;
  }
  return (
    <NotSentCard
      count={Math.max(count, waiting)}
      offline={offline}
      trouble={trouble}
      items={items}
      failed={failed}
      retrying={retrying}
      onRetryAll={() => {
        if (!retrying) {
          retry.mutate(null, {
            onError: (error) => {
              notifyFailure(error, "UNEXPECTED");
            },
          });
        }
      }}
      onReadAgain={readAgain}
    />
  );
}
