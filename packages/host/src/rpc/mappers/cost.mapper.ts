import { GetCostReportQuery } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.query";
import type { GetCostReportResponseDto } from "@repo/core/modules/cost/queries/get-cost-report/get-cost-report.response.dto";
import { GetTaskCostQuery } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.query";
import type { GetTaskCostResponseDto } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.response.dto";
import { ListCostChoicesQuery } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.query";
import type { ListCostChoicesResponseDto } from "@repo/core/modules/cost/queries/list-cost-choices/list-cost-choices.response.dto";
import type {
  Amount,
  CostChoices,
  CostReport,
  CostReportInput,
  CostScope,
  TaskCostInput,
  TaskCostRead,
} from "@repo/sdk";

type AmountDto = NonNullable<GetTaskCostResponseDto>["total"];

function toAmount(amount: AmountDto): Amount {
  return {
    usd: amount.usd,
    notKnown: amount.notKnown.map((one) => ({
      reason: one.reason,
      sessions: one.sessions,
      taskId: one.taskId,
      taskTitle: one.taskTitle,
      agent: one.agent,
      model: one.model,
    })),
  };
}

export function toGetTaskCostQuery(input: TaskCostInput): GetTaskCostQuery {
  return new GetTaskCostQuery({ taskId: input.taskId });
}

export function toTaskCost(cost: GetTaskCostResponseDto): TaskCostRead {
  if (cost === null) {
    return null;
  }
  return {
    total: toAmount(cost.total),
    runs: cost.runs.map(({ runId, parent, amount }) => ({
      runId,
      parent:
        parent === null
          ? null
          : { runId: parent.runId, seq: parent.seq, attempt: parent.attempt },
      amount: toAmount(amount),
    })),
    steps: cost.steps.map(({ runId, seq, attempt, amount }) => ({
      runId,
      seq,
      attempt,
      amount: toAmount(amount),
    })),
    sessions: cost.sessions.map(({ sessionId, amount }) => ({
      sessionId,
      amount: toAmount(amount),
    })),
  };
}

export function toGetCostReportQuery(
  input: CostReportInput,
): GetCostReportQuery {
  return new GetCostReportQuery({
    space: input.space,
    timeZone: input.timeZone,
    range: input.range,
    previous: input.previous,
    by: input.by,
    thenBy: input.thenBy,
    filters: input.filters,
  });
}

export function toCostReport(report: GetCostReportResponseDto): CostReport {
  return {
    scope: report.scope,
    serverTooOld: report.serverTooOld,
    othersAsOf: report.othersAsOf,
    by: report.by,
    thenBy: report.thenBy,
    filters: report.filters.map((one) => ({ by: one.by, in: [...one.in] })),
    total: toAmount(report.total),
    previous: report.previous === null ? null : toAmount(report.previous),
    uncounted: {
      sessions: report.uncounted.sessions,
      partly: report.uncounted.partly,
    },
    rows: report.rows.map((row) => ({
      key: row.key,
      name: row.name,
      detail: row.detail,
      only: { by: row.only.by, in: [...row.only.in] },
      amount: toAmount(row.amount),
      previous: row.previous === null ? null : toAmount(row.previous),
      top: row.top === null ? null : { name: row.top.name, usd: row.top.usd },
      startedAt: row.startedAt,
      lastActivityAt: row.lastActivityAt,
      target:
        row.target === null
          ? null
          : {
              taskId: row.target.taskId,
              orgId: row.target.orgId,
              sessionId: row.target.sessionId,
              runId: row.target.runId,
              seq: row.target.seq,
              opens: row.target.opens,
            },
    })),
    bars: report.bars.map(({ at, usd }) => ({ at, usd })),
    barSize: report.barSize,
    countedSince: report.countedSince,
  };
}

export function toListCostChoicesQuery(input: CostScope): ListCostChoicesQuery {
  return new ListCostChoicesQuery({
    space: input.space,
    timeZone: input.timeZone,
    range: input.range,
  });
}

export function toCostChoices(
  choices: ListCostChoicesResponseDto,
): CostChoices {
  return {
    dimensions: choices.dimensions.map(({ by, values }) => ({
      by,
      values: values.map(({ key, name, detail }) => ({ key, name, detail })),
    })),
  };
}
