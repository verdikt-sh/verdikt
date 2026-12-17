import type {
  FlowStepStartsInput,
  FlowStepStartsStored,
} from "@repo/server-contract/flow-step-starts.contract";

import type { Viewer } from "~/access/viewer";
import { AppendFlowStepStartsCommand } from "~/skill-uses/commands/append-flow-step-starts/append-flow-step-starts.command";
import type { AppendFlowStepStartsResponseDto } from "~/skill-uses/commands/append-flow-step-starts/append-flow-step-starts.response.dto";

export function toAppendFlowStepStartsCommand(
  input: FlowStepStartsInput,
  viewer: Viewer,
): AppendFlowStepStartsCommand {
  return new AppendFlowStepStartsCommand({
    memberId: viewer.memberId,
    starts: input.starts.map((start) => ({
      ...start,
      at: new Date(start.at),
    })),
  });
}

export function toFlowStepStartsStored(
  appended: AppendFlowStepStartsResponseDto,
): FlowStepStartsStored {
  return { stored: appended.stored };
}
