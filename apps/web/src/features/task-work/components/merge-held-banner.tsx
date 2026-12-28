import type { RunMerge } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";

import { Banner } from "~/components/ui/banner";
import { useLeaveOut } from "~/hooks/use-leave-out";
import { heldOnAgent, mergeFailureText } from "~/lib/lanes";

const RESOLVE = "Resolve in a session";

const OPEN_SESSION = "Open its session";

function sessionLink(params: { taskId: string; sessionId: string }) {
  return (label: React.ReactNode) => (
    <Link to="/tasks/$taskId/sessions/$sessionId" params={params}>
      {label}
    </Link>
  );
}

export function MergeHeldBanner({
  taskId,
  runId,
  seq,
  merge,
}: {
  taskId: string;
  runId: string;
  seq: number;
  merge: RunMerge;
}) {
  const { leaving, leaveOut } = useLeaveOut();
  const lane = merge.lanes.find(({ outcome }) => outcome === "conflict")?.lane;
  const sessionId = merge.agent?.sessionId ?? null;
  if (
    merge.phase !== "held" ||
    !heldOnAgent(merge.failure) ||
    lane === undefined
  ) {
    return null;
  }
  const label = merge.agent?.runsOnce === true ? OPEN_SESSION : RESOLVE;
  const resolve =
    sessionId === null
      ? { label, disabled: true as const }
      : {
          label,
          link: sessionLink({ taskId, sessionId }),
        };
  const leaveAction = {
    label: `Leave ${lane} out`,
    busy: leaving,
    onClick: () => {
      leaveOut({ runId, seq, lane });
    },
  };
  return (
    <Banner
      tone="warning"
      role="status"
      icon={<TriangleAlert aria-hidden="true" />}
      title={mergeFailureText(merge.failure, merge.agent)}
      actions={[resolve, leaveAction]}
    />
  );
}
