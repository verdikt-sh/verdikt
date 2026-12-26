import type {
  RunCode,
  RunCodeAt,
  RunCodeCounts,
  RunCodeFileDiff,
  RunCodeFileInput,
  RunCodeInput,
} from "@repo/sdk/checkpoint";
import { skipToken, useQuery } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

type Read<Data> = { data: Data | null; loading: boolean; failed: boolean };

function readOf<Data>(query: {
  data: Data | null | undefined;
  isPending: boolean;
  isError: boolean;
}): Read<Data> {
  return {
    data: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
  };
}

export function useRunCodes(
  taskId: string,
): Read<{ runs: readonly RunCodeAt[] }> {
  return readOf(
    useQuery(orpc.checkpoint.runCodes.queryOptions({ input: { taskId } })),
  );
}

export function useRunCodeCounts(
  taskId: string,
): Read<{ runs: readonly RunCodeCounts[] }> {
  return readOf(
    useQuery(orpc.checkpoint.runCodeCounts.queryOptions({ input: { taskId } })),
  );
}

export function useRunCode(input: RunCodeInput): Read<RunCode> {
  return readOf(
    useQuery(
      orpc.checkpoint.runCode.queryOptions({
        input,
        staleTime: Infinity,
        gcTime: 0,
      }),
    ),
  );
}

export function useRunCodeFile(
  input: RunCodeFileInput | null,
): Read<RunCodeFileDiff> {
  return readOf(
    useQuery(
      orpc.checkpoint.runCodeFile.queryOptions({
        input: input ?? skipToken,
        staleTime: Infinity,
      }),
    ),
  );
}
