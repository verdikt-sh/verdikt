import { useLeaveLaneOut } from "~/api/flow.mutations";
import { notifyFailure } from "~/lib/notify";

export type LeaveOut = {
  leaving: boolean;
  leaveOut: (input: { runId: string; seq: number; lane: string }) => void;
};

export function useLeaveOut(): LeaveOut {
  const leave = useLeaveLaneOut();
  return {
    leaving: leave.isPending,
    leaveOut: (input) => {
      leave.mutate(input, {
        onSuccess: ({ handled }) => {
          if (!handled) {
            notifyFailure(null, "FLOW.LANE_NOT_LEFT_OUT");
          }
        },
        onError: (error) => {
          notifyFailure(error, "FLOW.LANE_NOT_LEFT_OUT");
        },
      });
    },
  };
}
