import type { SecretSpace } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { useShownSpace } from "~/hooks/use-current-organisation";
import { secretsQuery } from "~/lib/host-queries";

const SHORTEST = 8;

export function useShortestSecret(enabled: boolean): number {
  const shown = useShownSpace();
  return (
    useQuery({
      ...secretsQuery({ space: shown.current }),
      enabled: enabled && !shown.isPending,
    }).data?.shortest ?? SHORTEST
  );
}

export function useSecrets(from: SecretSpace) {
  return useQuery(secretsQuery(from));
}
