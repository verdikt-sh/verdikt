import type { CommandInstall } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { notifyFailure } from "~/lib/notify";

export type CommandInstallChange = "install" | "remove";

export function useChangeCommandInstall() {
  const queryClient = useQueryClient();
  const queryKey = orpc.commandInstall.get.queryKey();
  return useMutation({
    mutationKey: orpc.commandInstall.key(),
    mutationFn: (change: CommandInstallChange): Promise<CommandInstall> =>
      orpc.commandInstall[change].call(),
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (install) => {
      queryClient.setQueryData(queryKey, install);
    },
    onError: (error) => {
      notifyFailure(error, "UNEXPECTED");
      return queryClient.invalidateQueries({ queryKey });
    },
  });
}
