import type {
  KeptSecret,
  SecretOverview,
  SecretSet,
  SetSecretInput,
} from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { orpc } from "~/lib/host";
import { secretsQuery } from "~/lib/host-queries";
import { optimisticMutation } from "~/lib/optimistic-mutation";

type SecretTyped = Omit<SetSecretInput, "from">;

function withSecretBack(
  kept: KeptSecret[],
  { name, before }: { name: string; before: KeptSecret[] },
): KeptSecret[] {
  const at = before.findIndex((secret) => secret.name === name);
  const secret = before[at];
  return secret === undefined || kept.some((other) => other.name === name)
    ? kept
    : kept.toSpliced(at, 0, secret);
}

function useSecretsRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: orpc.flowSecret.list.key() }),
      queryClient.invalidateQueries({ queryKey: orpc.tool.get.key() }),
    ]);
  };
}

export function useSetSecret() {
  const refresh = useSecretsRefresh();
  const { current } = useShownSpace();
  const { mutateAsync, isPending, reset } = useMutation({
    mutationKey: orpc.flowSecret.set.mutationKey(),
    mutationFn: (input: SecretTyped) =>
      orpc.flowSecret.set.call({ ...input, from: { space: current } }),
    gcTime: 0,
    onSettled: refresh,
  });
  return {
    isPending,
    mutateAsync: (input: SecretTyped): Promise<SecretSet> =>
      mutateAsync(input).finally(reset),
  };
}

export function useDeleteSecret(
  onFailed: (error: unknown, name: string) => void,
) {
  const queryClient = useQueryClient();
  const { current } = useShownSpace();
  return useMutation({
    ...optimisticMutation(queryClient, {
      queryKey: secretsQuery(current).queryKey,
      mutationKey: orpc.flowSecret.delete.mutationKey(),
      call: async (name: string) => {
        const { deleted } = await orpc.flowSecret.delete.call({
          from: { space: current },
          name,
        });
        if (!deleted) {
          throw new Error("The secret is still kept.");
        }
      },
      apply: (list: SecretOverview, name) => ({
        ...list,
        kept: list.kept.filter((secret) => secret.name !== name),
      }),
      revert: (list, { input, before }) => ({
        ...list,
        kept: withSecretBack(list.kept, { name: input, before: before.kept }),
      }),
    }),
    onError: onFailed,
  });
}

export function useKeepSecretsInFile(onFailed: (error: unknown) => void) {
  const refresh = useSecretsRefresh();
  return useMutation({
    mutationKey: orpc.flowSecret.keepInFile.mutationKey(),
    mutationFn: () => orpc.flowSecret.keepInFile.call(),
    onError: onFailed,
    onSettled: refresh,
  });
}
