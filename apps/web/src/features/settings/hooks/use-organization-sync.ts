import { useSyncStatus } from "~/api/sync.queries";
import { useSyncUnsent } from "~/api/unsent.queries";
import {
  NOT_SYNCING,
  type OrganizationSync,
  organizationSync,
} from "~/features/settings/lib/organization-sync";

function useOrganizationSync(): OrganizationSync {
  return useSyncStatus(organizationSync).data ?? NOT_SYNCING;
}

export function useServerRowSync(): OrganizationSync {
  const sync = useOrganizationSync();
  const unsent = useSyncUnsent();
  return unsent !== null && unsent.count > 0 ? { ...sync, waiting: 0 } : sync;
}
