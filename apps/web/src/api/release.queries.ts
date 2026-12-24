import {
  type NewerRelease,
  type ReleaseCheck,
  releaseCheckSchema,
} from "@repo/sdk/release";
import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { newerReleaseQuery } from "~/lib/host-queries";

export type ReleaseCheckState =
  | Exclude<ReleaseCheck["status"], "newer">
  | "checking"
  | "failed"
  | "idle";

export function useNewerRelease(): NewerRelease {
  return useQuery(newerReleaseQuery()).data ?? null;
}

export function useCheckReleasesNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: orpc.release.checkNow.mutationKey(),
    mutationFn: () => orpc.release.checkNow.call(),
    onSuccess: (check) => {
      queryClient.setQueryData(newerReleaseQuery().queryKey, check.release);
    },
  });
}

export function useReleaseCheckState(): ReleaseCheckState {
  const states = useMutationState({
    filters: { mutationKey: orpc.release.checkNow.mutationKey() },
    select: (mutation): ReleaseCheckState => {
      const { status, data } = mutation.state;
      if (status === "pending") {
        return "checking";
      }
      if (status === "error") {
        return "failed";
      }
      const check = releaseCheckSchema.safeParse(data);
      if (!check.success) {
        return "idle";
      }
      return check.data.status === "newer" ? "current" : check.data.status;
    },
  });
  return states.at(-1) ?? "idle";
}
