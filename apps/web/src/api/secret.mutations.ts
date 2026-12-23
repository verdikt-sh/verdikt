import type { SetSecretInput } from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { secretsQuery } from "~/lib/host-queries";

function useSecretsRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: secretsQuery().queryKey });
}

export function useSetSecret() {
  const refresh = useSecretsRefresh();
  return useMutation({
    mutationKey: orpc.flowSecret.set.mutationKey(),
    mutationFn: (input: SetSecretInput) => orpc.flowSecret.set.call(input),
    onSettled: refresh,
  });
}

export function useDeleteSecret() {
  const refresh = useSecretsRefresh();
  return useMutation({
    mutationKey: orpc.flowSecret.delete.mutationKey(),
    mutationFn: (name: string) => orpc.flowSecret.delete.call({ name }),
    onSettled: refresh,
  });
}

export function useKeepSecretsInFile() {
  const refresh = useSecretsRefresh();
  return useMutation({
    mutationKey: orpc.flowSecret.keepInFile.mutationKey(),
    mutationFn: () => orpc.flowSecret.keepInFile.call(),
    onSettled: refresh,
  });
}
