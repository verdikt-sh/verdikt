import { LeaveLaneOutCommand } from "@repo/core/modules/flow/commands/leave-lane-out/leave-lane-out.command";
import type { LeaveLaneOutInput } from "@repo/sdk";

export function toLeaveLaneOutCommand(
  input: LeaveLaneOutInput,
): LeaveLaneOutCommand {
  return new LeaveLaneOutCommand({
    runId: input.runId,
    seq: input.seq,
    lane: input.lane,
  });
}
