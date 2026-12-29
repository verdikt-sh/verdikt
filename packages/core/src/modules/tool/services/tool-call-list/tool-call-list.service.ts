import { Inject, Injectable } from "@nestjs/common";
import {
  TOOL_DB,
  type ToolDb,
} from "@repo/core/modules/tool/database/tool.tables";
import type {
  KeptGiven,
  ToolCallEnding,
  ToolCallOutput,
  ToolCallStatus,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolLevel } from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  TOOL_GIVEN_JSON,
  TOOL_OUTPUTS_JSON,
  toolCallerOf,
} from "@repo/core/modules/tool/mappers/tool-call.mapper";
import type { ToolCallResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import type { ListLastToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.response.dto";
import type { ListToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";
import {
  ToolCatalogService,
  type ToolRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import type { ToolCallTable } from "@repo/db/sqlite/tables/tool-call.table";
import type { Selectable } from "kysely";

export interface ToolCallsInput extends ToolRef {
  level: ToolLevel;
  limit: number;
}

export interface NotificationCall {
  id: string;
  event: string;
  given: KeptGiven;
  status: ToolCallStatus;
  ending: ToolCallEnding | null;
  failure: string | null;
  outputs: ToolCallOutput[];
  createdAt: Date;
  endedAt: Date | null;
}

const LISTED = [
  "id",
  "root",
  "tool",
  "caller",
  "task_id",
  "session_id",
  "run_id",
  "step_seq",
  "step_attempt",
  "caller_name",
  "arguments",
  "status",
  "ending",
  "exit_code",
  "created_at",
  "started_at",
  "ended_at",
] as const satisfies readonly (keyof ToolCallTable)[];

const NOTIFIED = [
  "id",
  "caller_name",
  "arguments",
  "status",
  "ending",
  "failure",
  "result",
  "created_at",
  "ended_at",
] as const satisfies readonly (keyof ToolCallTable)[];

type NotifiedRow = Pick<Selectable<ToolCallTable>, (typeof NOTIFIED)[number]>;

type ListedRow = Pick<Selectable<ToolCallTable>, (typeof LISTED)[number]>;

@Injectable()
export class ToolCallListService {
  public constructor(
    @Inject(TOOL_DB) private readonly db: ToolDb,
    private readonly catalog: ToolCatalogService,
  ) {}

  public async calls({
    name,
    limit,
    ...place
  }: ToolCallsInput): Promise<ListToolCallsResponseDto> {
    const rows = await this.db
      .selectFrom("tool_call")
      .select(LISTED)
      .where("root", "=", await this.catalog.rootOf(place))
      .where("tool", "=", name)
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return { calls: rows.map((row) => this.listed(row)) };
  }

  public async notificationCalls(
    name: string,
    limit: number,
  ): Promise<NotificationCall[]> {
    const rows = await this.db
      .selectFrom("tool_call")
      .select(NOTIFIED)
      .where(
        "root",
        "=",
        await this.catalog.rootOf({ repoId: null, level: "personal" }),
      )
      .where("tool", "=", name)
      .where("caller", "=", "notification")
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map((row) => this.notified(row));
  }

  public async lastNotificationCalls(): Promise<Map<string, NotificationCall>> {
    const root = await this.catalog.rootOf({
      repoId: null,
      level: "personal",
    });
    const rows = await this.db
      .selectFrom("tool_call")
      .select([...NOTIFIED, "tool"])
      .where("root", "=", root)
      .where("caller", "=", "notification")
      .where((where) =>
        where(
          where.refTuple("tool", "created_at"),
          "in",
          where
            .selectFrom("tool_call as last")
            .select(({ fn }) => [
              "last.tool",
              fn.max("last.created_at").as("created_at"),
            ])
            .where("last.root", "=", root)
            .where("last.caller", "=", "notification")
            .groupBy("last.tool")
            .$asTuple("tool", "created_at"),
        ),
      )
      .orderBy("id")
      .execute();
    return new Map(rows.map((row) => [row.tool, this.notified(row)]));
  }

  public async taskCalls(taskId: string): Promise<ListToolCallsResponseDto> {
    const rows = await this.db
      .selectFrom("tool_call")
      .select(LISTED)
      .where("task_id", "=", taskId)
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return { calls: rows.map((row) => this.listed(row)) };
  }

  public async lastCalls(): Promise<ListLastToolCallsResponseDto> {
    const [rows, repoIds] = await Promise.all([
      this.db
        .selectFrom("tool_call")
        .select(LISTED)
        .where((where) =>
          where(
            where.refTuple("root", "tool", "created_at"),
            "in",
            where
              .selectFrom("tool_call as last")
              .select(({ fn }) => [
                "last.root",
                "last.tool",
                fn.max("last.created_at").as("created_at"),
              ])
              .groupBy(["last.root", "last.tool"])
              .$asTuple("root", "tool", "created_at"),
          ),
        )
        .orderBy("id")
        .execute(),
      this.catalog.repoIdsByRoot(),
    ]);
    const last = new Map(
      rows.map((row) => [JSON.stringify([row.root, row.tool]), row]),
    );
    return {
      calls: [...last.values()].flatMap((row) => {
        const repoId = repoIds.get(row.root);
        return repoId === undefined ? [] : [{ repoId, call: this.listed(row) }];
      }),
    };
  }

  private notified(row: NotifiedRow): NotificationCall {
    return {
      id: row.id,
      event: row.caller_name ?? "",
      given: TOOL_GIVEN_JSON.parse(row.arguments),
      status: row.status,
      ending: row.ending,
      failure: row.failure,
      outputs: row.result === null ? [] : TOOL_OUTPUTS_JSON.parse(row.result),
      createdAt: row.created_at,
      endedAt: row.ended_at,
    };
  }

  private listed(row: ListedRow): ToolCallResponseDto {
    return {
      id: row.id,
      name: row.tool,
      level: this.catalog.levelOf(row.root),
      caller: toolCallerOf(row),
      given: TOOL_GIVEN_JSON.parse(row.arguments),
      status: row.status,
      ending: row.ending,
      exitCode: row.exit_code,
      createdAt: row.created_at.toISOString(),
      startedAt: row.started_at?.toISOString() ?? null,
      endedAt: row.ended_at?.toISOString() ?? null,
    };
  }
}
