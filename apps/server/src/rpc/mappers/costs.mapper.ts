import type {
  AppendCostsInput,
  CostsAppended,
  CostsForgotten,
  ForgetCostsInput,
  PullCostsInput,
  PulledCosts,
} from "@repo/server-contract/costs.contract";

import type { Viewer } from "~/access/viewer";
import { AppendCostsCommand } from "~/costs/commands/append-costs/append-costs.command";
import type { AppendCostsResponseDto } from "~/costs/commands/append-costs/append-costs.response.dto";
import { ForgetCostsCommand } from "~/costs/commands/forget-costs/forget-costs.command";
import type { ForgetCostsResponseDto } from "~/costs/commands/forget-costs/forget-costs.response.dto";
import { PullCostsQuery } from "~/costs/queries/pull-costs/pull-costs.query";
import type { PullCostsResponseDto } from "~/costs/queries/pull-costs/pull-costs.response.dto";

export function toAppendCostsCommand(
  input: AppendCostsInput,
  viewer: Viewer,
): AppendCostsCommand {
  return new AppendCostsCommand({
    memberId: viewer.memberId,
    slots: input.slots,
    sessions: input.sessions,
  });
}

export function toCostsAppended({
  slots,
  sessions,
}: AppendCostsResponseDto): CostsAppended {
  return { slots, sessions };
}

export function toForgetCostsCommand(
  input: ForgetCostsInput,
  viewer: Viewer,
): ForgetCostsCommand {
  return new ForgetCostsCommand({
    memberId: viewer.memberId,
    taskIds: input.taskIds,
  });
}

export function toCostsForgotten({
  tasks,
}: ForgetCostsResponseDto): CostsForgotten {
  return { tasks };
}

export function toPullCostsQuery(
  { after, limit, who }: PullCostsInput,
  { memberId, permissions }: Viewer,
): PullCostsQuery {
  return new PullCostsQuery({
    memberId,
    after,
    limit,
    who: permissions.includes("insights:read") ? who : "me",
  });
}

export function toPulledCosts({
  who,
  forgotten,
  slots,
  sessions,
  cursor,
  more,
}: PullCostsResponseDto): PulledCosts {
  return { who, forgotten, slots, sessions, cursor, more };
}
