import type { ToolQuestions } from "@repo/sdk";
import { queryOptions, skipToken } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function toolQuestionsQuery() {
  return queryOptions<ToolQuestions>({
    queryKey: orpc.tool.watchQuestions.key(),
    queryFn: skipToken,
  });
}

export function taskToolCallsQuery(taskId: string) {
  return orpc.tool.taskCalls.queryOptions({
    input: { taskId },
    staleTime: Infinity,
  });
}
