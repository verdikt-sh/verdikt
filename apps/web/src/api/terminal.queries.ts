import { useQuery } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

const NONE: readonly string[] = [];

export function useForegroundCommands(taskId: string): readonly string[] {
  return (
    useQuery(
      orpc.terminal.foregroundCommands.queryOptions({
        input: { taskId },
        staleTime: 0,
        gcTime: 0,
      }),
    ).data?.commands ?? NONE
  );
}
