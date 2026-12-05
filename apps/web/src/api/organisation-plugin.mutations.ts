import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";

import { orpc } from "~/lib/host";

export function useOrganisationPluginRefresh(): void {
  const { mutate } = useMutation({
    mutationKey: orpc.organisationPlugin.refresh.mutationKey(),
    mutationFn: () => orpc.organisationPlugin.refresh.call(),
  });
  useEffect(() => {
    mutate();
  }, [mutate]);
}
