import { useSyncRestored } from "~/api/sync.queries";
import { RestoredCard } from "~/features/settings/components/restored-card";
import { useCurrentConnection } from "~/hooks/use-current-connection";

export function RestoredCardContainer() {
  const { orgId, connection } = useCurrentConnection();
  const restored = useSyncRestored(orgId);
  if (restored === null || connection === null) {
    return null;
  }
  return (
    <RestoredCard
      organisation={connection.organisation.name}
      at={restored.at}
    />
  );
}
