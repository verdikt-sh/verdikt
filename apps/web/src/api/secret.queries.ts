import { useQuery } from "@tanstack/react-query";

import { secretsQuery } from "~/lib/host-queries";

const SHORTEST = 8;

export function useShortestSecret(enabled: boolean): number {
  return useQuery({ ...secretsQuery(), enabled }).data?.shortest ?? SHORTEST;
}

export function useSecretOverview() {
  return useQuery(secretsQuery());
}
