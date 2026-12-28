import type { OrganisationServerUpdate } from "@repo/sdk";

import { useStartServerUpdate } from "~/api/server-update.mutations";
import { notifyFailure } from "~/lib/notify";

export function useUpdateServer(): (update: OrganisationServerUpdate) => void {
  const { mutate } = useStartServerUpdate();
  return ({ orgId, organisation, offered }) => {
    if (offered === null) {
      return;
    }
    mutate(
      { orgId, version: offered.version },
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
