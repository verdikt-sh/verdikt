import type {
  AcknowledgeServerUpdateInput,
  ServerUpdateRead,
  StartServerUpdateInput,
} from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { serverUpdateQuery } from "~/lib/server-update-query";

type Progress = NonNullable<ServerUpdateRead>["progress"];

function withProgress(
  update: ServerUpdateRead,
  progress: Progress,
): ServerUpdateRead {
  return update === null ? null : { ...update, progress };
}

export function useStartServerUpdate(orgId: string) {
  return useMutation(
    optimisticMutation(useQueryClient(), {
      queryKey: serverUpdateQuery(orgId).queryKey,
      mutationKey: [...orpc.serverUpdate.start.mutationKey(), orgId],
      call: (input: StartServerUpdateInput) =>
        orpc.serverUpdate.start.call(input),
      apply: (update: ServerUpdateRead, { version }) =>
        withProgress(update, {
          from: update?.version ?? version,
          to: version,
          phase: "updating",
          failure: null,
          isWatched: true,
        }),
      revert: (update, { before }) =>
        withProgress(update, before?.progress ?? null),
    }),
  );
}

export function useAcknowledgeServerUpdate(orgId: string) {
  return useMutation(
    optimisticMutation(useQueryClient(), {
      queryKey: serverUpdateQuery(orgId).queryKey,
      mutationKey: [...orpc.serverUpdate.acknowledge.mutationKey(), orgId],
      call: (input: AcknowledgeServerUpdateInput) =>
        orpc.serverUpdate.acknowledge.call(input),
      apply: (update: ServerUpdateRead) => withProgress(update, null),
      revert: (update, { before }) =>
        withProgress(update, before?.progress ?? null),
    }),
  );
}
