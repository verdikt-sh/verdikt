import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";

type Module = Exclude<keyof typeof orpc, "key">;

const READ_AFTER: Partial<Record<string, readonly Module[]>> = {
  agentAccount: ["agentAccount"],
  checkpoint: ["checkpoint", "task", "document", "comment", "flow", "variant"],
  commandInstall: ["commandInstall"],
  comment: ["comment"],
  document: ["document", "comment"],
  export: ["export"],
  flow: ["flow", "task", "session", "script", "variant", "skill"],
  flowSecret: ["flowSecret", "flow"],
  insights: ["insights"],
  mcpServer: ["mcpServer", "script", "session", "flow"],
  notification: ["notification"],
  openIn: ["openIn"],
  problemReport: ["problemReport"],
  script: ["script", "flow", "task"],
  session: ["session", "task", "flow"],
  task: [
    "task",
    "taskPanel",
    "session",
    "flow",
    "script",
    "variant",
    "document",
    "comment",
    "team",
  ],
  taskPanel: ["taskPanel"],
  variant: ["variant", "flow", "task"],
};

async function mutationsSettled(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  if (queryClient.isMutating() === 0) {
    return;
  }
  const settled = Promise.withResolvers<void>();
  const leave = () => settled.resolve();
  const stop = queryClient.getMutationCache().subscribe(() => {
    if (queryClient.isMutating() === 0) {
      settled.resolve();
    }
  });
  signal.addEventListener("abort", leave, { once: true });
  await settled.promise;
  stop();
  signal.removeEventListener("abort", leave);
}

function readAgain(queryClient: QueryClient, written: readonly string[]) {
  const read = written.map((module) => READ_AFTER[module]);
  if (read.includes(undefined)) {
    void queryClient.invalidateQueries();
    return;
  }
  for (const module of new Set(read.flatMap((modules) => modules ?? []))) {
    void queryClient.invalidateQueries({ queryKey: orpc[module].key() });
  }
}

async function follow(
  queryClient: QueryClient,
  signal: AbortSignal,
): Promise<void> {
  const writes = await orpc.system.watchCommandWrites.call(undefined, {
    signal,
  });
  for await (const { modules } of writes) {
    await mutationsSettled(queryClient, signal);
    readAgain(queryClient, modules);
  }
}

export function useCommandWriteFeed(): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection !== "connected") {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "commands that wrote",
      signal: stop.signal,
      follow: (signal) => follow(queryClient, signal),
      rereads: taskListQuery().queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [connection, queryClient]);
}
