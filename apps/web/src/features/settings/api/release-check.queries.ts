import { type ReleaseCheck, releaseCheckSchema } from "@repo/sdk/release";
import { useMutationState } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export type ReleaseCheckState =
  | Exclude<ReleaseCheck["status"], "newer">
  | "checking"
  | "failed"
  | "idle";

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
