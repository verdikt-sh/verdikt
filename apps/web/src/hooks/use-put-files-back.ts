import { useQueryClient } from "@tanstack/react-query";

import { usePutBackMerge } from "~/api/variant.mutations";
import { taskListQuery } from "~/lib/host-queries";
import { notifyFailure, notifyUntilDismissed } from "~/lib/notify";
import { namedFiles, shortCommit } from "~/lib/restore-steps";

export type PutFilesBack = { puttingBack: boolean; putBack: () => void };

export function usePutFilesBack(taskId: string): PutFilesBack {
  const merge = usePutBackMerge();
  const queryClient = useQueryClient();
  const titleNow = (): string =>
    queryClient
      .getQueryData(taskListQuery().queryKey)
      ?.tasks.find(({ id }) => id === taskId)?.title ?? "";
  return {
    puttingBack: merge.isPending,
    putBack: () => {
      merge.mutateAsync({ taskId }).then(
        (answer) => {
          if (answer.outcome === "failed") {
            notifyFailure(null, "FLOW_STEP.CONFLICT_NOT_PUT_BACK");
          } else if (answer.outcome === "playing") {
            notifyFailure(null, "FLOW_STEP.CONFLICT_STILL_PLAYING");
          } else if (answer.kept !== null) {
            notifyUntilDismissed("FLOW_STEP.CONFLICT_PUT_BACK", {
              about: taskId,
              values: {
                title: titleNow(),
                files: namedFiles(answer.kept.paths),
                commit: shortCommit(answer.kept.commit),
              },
            });
          }
        },
        (error: unknown) => {
          notifyFailure(error, "FLOW_STEP.CONFLICT_NOT_PUT_BACK");
        },
      );
    },
  };
}
