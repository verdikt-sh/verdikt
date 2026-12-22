import type { RunMerge } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";

import { useLeaveLaneOut } from "~/api/flow.mutations";
import { Banner } from "~/components/ui/banner";
import { heldOnAgent, mergeFailureText } from "~/lib/lanes";
import { notifyFailure } from "~/lib/notify";

const RESOLVE = "Resolve in a session";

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
  const leave = useLeaveLaneOut();
  const lane = merge.lanes.find(({ outcome }) => outcome === "conflict")?.lane;
  const sessionId = merge.agent?.sessionId ?? null;
  if (
    merge.phase !== "held" ||
    !heldOnAgent(merge.failure) ||
    lane === undefined
  ) {
    return null;
  }
  const resolve =
    sessionId === null
      ? { label: RESOLVE, disabled: true as const }
      : {
          label: RESOLVE,
          link: sessionLink({ taskId, sessionId }),
        };
  const leaveOut = {
    label: `Leave ${lane} out`,
    busy: leave.isPending,
    onClick: () => {
      leave.mutate(
        { runId, seq, lane },
        {
          onSuccess: ({ handled }) => {
            if (!handled) {
              notifyFailure(null, "FLOW.LANE_NOT_LEFT_OUT");
            }
          },
          onError: (error) => {
            notifyFailure(error, "FLOW.LANE_NOT_LEFT_OUT");
          },
        },
      );
    },
  };
  return (
    <Banner
      tone="warning"
      role="status"
      icon={<TriangleAlert aria-hidden="true" />}
      title={mergeFailureText(merge.failure)}
      actions={[resolve, leaveOut]}
    />
  );
}
