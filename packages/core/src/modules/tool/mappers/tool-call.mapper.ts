import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";
import {
  isToolAsker,
  type KeptGiven,
  type ToolCaller,
  type ToolCallLog,
  type ToolCallOutput,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolCallTable } from "@repo/db/sqlite/tables/tool-call.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

type CallerColumns = Pick<
  Selectable<ToolCallTable>,
  | "caller"
  | "task_id"
  | "session_id"
  | "run_id"
  | "step_seq"
  | "step_attempt"
  | "caller_name"
>;

export const TOOL_GIVEN_JSON = versionedJson<KeptGiven>(
  z.object({
    values: z.record(z.string(), z.array(z.string())),
    arguments: z.array(z.string()),
    masked: z.object({
      values: z.array(z.string()),
      arguments: z.boolean(),
    }),
  }),
);

export const TOOL_OUTPUTS_JSON = versionedJson<ToolCallOutput[]>(
  z.array(
    z.object({
      name: z.string(),
      value: z.string().nullable(),
      isText: z.boolean(),
      isCut: z.boolean(),
    }),
  ),
);

const LOG_JSON = versionedJson<ToolCallLog>(
  z.object({
    lines: z.array(
      z.object({
        n: z.number().int(),
        stream: z.enum(["out", "err"]),
        text: z.string(),
      }),
    ),
    dropped: z.number().int(),
  }),
);

export function toolCallerOf(row: CallerColumns): ToolCaller {
  const taskId = row.task_id ?? "";
  const name = row.caller_name ?? "";
  if (row.caller === "person") {
    return { kind: "person" };
  }
  if (row.caller === "notification") {
    return { kind: "notification", event: name };
  }
  return row.caller === "agent"
    ? {
        kind: "agent",
        taskId,
        sessionId: row.session_id ?? "",
        agent: name,
      }
    : {
        kind: "flow",
        taskId,
        runId: row.run_id ?? "",
        stepSeq: row.step_seq ?? 0,
        attempt: row.step_attempt ?? 0,
        flow: name,
      };
}

function callerNameOf(caller: ToolCaller): string | null {
  if (caller.kind === "person") {
    return null;
  }
  if (caller.kind === "notification") {
    return caller.event;
  }
  return caller.kind === "agent" ? caller.agent : caller.flow;
}

function callerColumnsOf(caller: ToolCaller): CallerColumns {
  return {
    caller: caller.kind,
    task_id: isToolAsker(caller) ? caller.taskId : null,
    session_id: caller.kind === "agent" ? caller.sessionId : null,
    run_id: caller.kind === "flow" ? caller.runId : null,
    step_seq: caller.kind === "flow" ? caller.stepSeq : null,
    step_attempt: caller.kind === "flow" ? caller.attempt : null,
    caller_name: callerNameOf(caller),
  };
}

export class ToolCallMapper implements PersistenceMapper<
  ToolCallAggregate,
  ToolCallTable
> {
  public toDomain(row: Selectable<ToolCallTable>): ToolCallAggregate {
    return new ToolCallAggregate({
      id: row.id,
      props: {
        root: row.root,
        tool: row.tool,
        fingerprint: row.fingerprint,
        caller: toolCallerOf(row),
        runsIn: row.runs_in,
        given: TOOL_GIVEN_JSON.parse(row.arguments),
        status: row.status,
        ending: row.ending,
        exitCode: row.exit_code,
        failure: row.failure,
        outputs:
          row.result === null ? null : TOOL_OUTPUTS_JSON.parse(row.result),
        log: LOG_JSON.parse(row.log),
        startedAt: row.started_at,
        endedAt: row.ended_at,
      },
      createdAt: row.created_at,
      updatedAt: row.ended_at ?? row.started_at ?? row.created_at,
    });
  }

  public toPersistence(call: ToolCallAggregate): Insertable<ToolCallTable> {
    return {
      id: call.id,
      root: call.root,
      tool: call.tool,
      fingerprint: call.fingerprint,
      ...callerColumnsOf(call.caller),
      runs_in: call.runsIn,
      arguments: TOOL_GIVEN_JSON.stringify(call.given),
      status: call.status,
      ending: call.ending,
      exit_code: call.exitCode,
      failure: call.failure,
      result:
        call.outputs === null
          ? null
          : TOOL_OUTPUTS_JSON.stringify(call.outputs),
      log: LOG_JSON.stringify(call.log),
      created_at: call.createdAt,
      started_at: call.startedAt,
      ended_at: call.endedAt,
    };
  }
}
