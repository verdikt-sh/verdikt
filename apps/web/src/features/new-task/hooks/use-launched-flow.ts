import type { FlowDetail, LaunchFrom } from "@repo/sdk";

import { useFlow } from "~/api/flow.queries";
import { offersLocal } from "~/lib/flow-launch-from";

export type LaunchedFlow = {
  flow: FlowDetail | null;
  loading: boolean;
  failed: boolean;
};

export function useLaunchedFlow(
  id: string | null,
  from: LaunchFrom,
): LaunchedFlow {
  const base = useFlow(id);
  const offered = base.flow !== null && offersLocal(base.flow);
  const local = useFlow(offered ? id : null, "local");
  if (!offered || from === "base") {
    return base;
  }
  return local.loading ? { ...local, flow: base.flow } : local;
}
