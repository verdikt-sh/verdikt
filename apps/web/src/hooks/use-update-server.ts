import type { OrganisationServerUpdate } from "@repo/sdk";

import { useStartServerUpdate } from "~/api/server-update.mutations";
import { notifyFailure } from "~/lib/notify";

export function useUpdateServer(
  update: OrganisationServerUpdate | null,
): (version: string) => void {
  const orgId = update?.orgId ?? "";
  const { mutate } = useStartServerUpdate(orgId);
  return (version) => {
    if (update === null) {
      return;
    }
    const { organisation } = update;
    mutate(
      { orgId, version },
      {
        onError: (error) => {
          notifyFailure(error, {
            code: "UNEXPECTED",
            values: { organisation, server: `${organisation}'s server` },
          });
        },
      },
    );
  };
}
