import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useCommandQuestionActions } from "~/hooks/use-command-questions";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type Store = ReturnType<typeof useCommandQuestionActions>;

async function follow(store: Store, signal: AbortSignal): Promise<void> {
  const batches = await orpc.commandQuestion.watchOpen.call(undefined, {
    signal,
  });
  for await (const { questions } of batches) {
    store.replace(questions);
  }
}

export function useCommandQuestionFeed(): void {
  const queryClient = useQueryClient();
  const store = useCommandQuestionActions();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "questions of the agents' commands",
      signal: stop.signal,
      follow: (signal) => follow(store, signal),
      rereads: taskListQuery().queryKey,
    });
    return () => {
      stop.abort();
      store.replace([]);
    };
  }, [connection, queryClient, store]);
}
