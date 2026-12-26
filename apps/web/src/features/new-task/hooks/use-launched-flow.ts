import type { FlowDetail, LaunchFrom } from "@repo/sdk";

import { useFlow } from "~/api/flow.queries";
import { offersLocal } from "~/lib/flow-launch-from";
import { AT_DEFAULT, type StartAsk } from "~/lib/start-ask";

export type LaunchedFlow = {
  flow: FlowDetail | null;
  loading: boolean;
  failed: boolean;
};

export function useLaunchedFlow(
  id: string | null,
  { from, start }: { from: LaunchFrom; start: StartAsk | null },
): LaunchedFlow {
  const at = start ?? AT_DEFAULT;
  const base = useFlow(start === null ? null : id, { start: at });
  const offered = base.flow !== null && offersLocal(base.flow);
  const local = useFlow(offered ? id : null, {
    from: "local",
    start: at,
  });
  if (start === null) {
    return { flow: null, loading: id !== null, failed: false };
  }
  if (!offered || from === "base") {
    return base;
  }
  return local.loading ? { ...local, flow: base.flow } : local;
}
