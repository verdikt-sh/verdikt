import type {
  AcknowledgeServerUpdateInput,
  ServerUpdates,
  StartServerUpdateInput,
} from "@repo/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { optimisticMutation } from "~/lib/optimistic-mutation";
import { serverUpdatesQuery } from "~/lib/server-updates-query";

type Progress = ServerUpdates["updates"][number]["progress"];

function withProgress(
  { updates }: ServerUpdates,
  { orgId, progress }: { orgId: string; progress: Progress },
): ServerUpdates {
  return {
    updates: updates.map((update) =>
      update.orgId === orgId ? { ...update, progress } : update,
    ),
  };
}

function progressBefore(before: ServerUpdates, orgId: string): Progress {
  return (
    before.updates.find((update) => update.orgId === orgId)?.progress ?? null
  );
}

export function useStartServerUpdate() {
  return useMutation(
    optimisticMutation(useQueryClient(), {
      queryKey: serverUpdatesQuery().queryKey,
      mutationKey: orpc.serverUpdate.start.mutationKey(),
      call: (input: StartServerUpdateInput) =>
        orpc.serverUpdate.start.call(input),
      apply: (list: ServerUpdates, { orgId, version }) => {
        const from =
          list.updates.find((update) => update.orgId === orgId)?.version ??
          version;
        return withProgress(list, {
          orgId,
          progress: { from, to: version, phase: "updating", failure: null },
        });
      },
      revert: (list, { input: { orgId }, before }) =>
        withProgress(list, { orgId, progress: progressBefore(before, orgId) }),
    }),
  );
}

export function useAcknowledgeServerUpdate() {
  return useMutation(
    optimisticMutation(useQueryClient(), {
      queryKey: serverUpdatesQuery().queryKey,
      mutationKey: orpc.serverUpdate.acknowledge.mutationKey(),
      call: (input: AcknowledgeServerUpdateInput) =>
        orpc.serverUpdate.acknowledge.call(input),
      apply: (list: ServerUpdates, { orgId }) =>
        withProgress(list, { orgId, progress: null }),
      revert: (list, { input: { orgId }, before }) =>
        withProgress(list, { orgId, progress: progressBefore(before, orgId) }),
    }),
  );
}
