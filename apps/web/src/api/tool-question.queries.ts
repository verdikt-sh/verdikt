import type { ToolCall, ToolQuestion, ToolQuestions } from "@repo/sdk";
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { rereadEvenIfPreloading } from "~/lib/reread";
import {
  taskToolCallsQuery,
  toolQuestionsQuery,
} from "~/lib/tool-question-queries";

const NO_QUESTIONS: ToolQuestions = { questions: [] };

export function useToolQuestions(): readonly ToolQuestion[] {
  const { data = NO_QUESTIONS } = useQuery(toolQuestionsQuery());
  return data.questions;
}

async function followQuestions(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const lists = await orpc.tool.watchQuestions.call(undefined, { signal });
  for await (const list of lists) {
    queryClient.setQueryData(toolQuestionsQuery().queryKey, list);
  }
}

export function useToolQuestionFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "tool questions",
      signal: stop.signal,
      follow: (signal) => followQuestions(queryClient, signal),
      rereads: toolQuestionsQuery().queryKey,
    });
    return () => {
      stop.abort();
      queryClient.setQueryData(toolQuestionsQuery().queryKey, NO_QUESTIONS);
    };
  }, [connection, queryClient]);
}

async function followTaskCalls({
  queryClient,
  taskId,
  signal,
}: {
  queryClient: QueryClient;
  taskId: string;
  signal: AbortSignal;
}): Promise<void> {
  const changes = await orpc.tool.watchTaskCalls.call({ taskId }, { signal });
  for (;;) {
    const change = await changes.next();
    if (change.done === true) {
      return;
    }
    void rereadEvenIfPreloading(
      queryClient,
      taskToolCallsQuery(taskId).queryKey,
    );
  }
}

export function useTaskToolCalls(taskId: string): readonly ToolCall[] | null {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "tool calls of the task",
      signal: stop.signal,
      follow: (signal) => followTaskCalls({ queryClient, taskId, signal }),
      rereads: taskToolCallsQuery(taskId).queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient, taskId]);
  return (
    useQuery({ ...taskToolCallsQuery(taskId), refetchOnMount: "always" }).data
      ?.calls ?? null
  );
}

export function useKeptToolSteps({
  taskId,
  runId,
}: {
  taskId: string;
  runId: string;
}): { seqs: readonly number[]; loading: boolean; failed: boolean } {
  const { data, isPending, isError } = useQuery(taskToolCallsQuery(taskId));
  return {
    seqs: (data?.calls ?? []).flatMap(({ caller }) =>
      caller.kind === "flow" && caller.runId === runId ? [caller.stepSeq] : [],
    ),
    loading: isPending,
    failed: isError,
  };
}
