import { Inject, Injectable } from "@nestjs/common";
import { isRead, type SpaceRead } from "@repo/core/libs/space/space-read";
import {
  TOOL_DB,
  type ToolDb,
  type ToolTables,
} from "@repo/core/modules/tool/database/tool.tables";
import type { ToolLevel } from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  TOOL_GIVEN_JSON,
  toolCallerOf,
} from "@repo/core/modules/tool/mappers/tool-call.mapper";
import type { ToolCallResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import type { ListLastToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.response.dto";
import type {
  ListToolCallsInSpacesResponseDto,
  ListToolCallsResponseDto,
} from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";
import {
  ToolCatalogService,
  type ToolRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolTaskService } from "@repo/core/modules/tool/services/tool-task/tool-task.service";
import type { ToolCallTable } from "@repo/db/sqlite/tables/tool-call.table";
import type {
  Expression,
  ExpressionBuilder,
  Selectable,
  SqlBool,
} from "kysely";

export interface ToolCallsInput extends ToolRef {
  level: ToolLevel;
  limit: number;
  space: SpaceRead;
}

export interface LastToolCallsInput {
  space: SpaceRead;
}

type CallFilter = (
  eb: ExpressionBuilder<ToolTables, "tool_call">,
) => Expression<SqlBool>;

interface CallsInSpace {
  readonly where: CallFilter;
  readonly spaces: ReadonlyMap<string | null, string | null>;
}

const LISTED = [
  "id",
  "org_id",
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

type ListedRow = Pick<Selectable<ToolCallTable>, (typeof LISTED)[number]>;

@Injectable()
export class ToolCallListService {
  public constructor(
    @Inject(TOOL_DB) private readonly db: ToolDb,
    private readonly catalog: ToolCatalogService,
    private readonly tasks: ToolTaskService,
  ) {}

  public async calls({
    name,
    limit,
    space,
    ...place
  }: ToolCallsInput): Promise<ListToolCallsInSpacesResponseDto> {
    const [root, { where, spaces }] = await Promise.all([
      this.catalog.rootOf(place),
      this.inSpace(space),
    ]);
    const rows = await this.db
      .selectFrom("tool_call")
      .select(LISTED)
      .where("root", "=", root)
      .where("tool", "=", name)
      .where(where)
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return {
      calls: rows.map((row) => ({
        ...this.listed(row),
        orgId: spaces.get(row.org_id) ?? null,
      })),
    };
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

  public async lastCalls({
    space,
  }: LastToolCallsInput): Promise<ListLastToolCallsResponseDto> {
    const { where: inRead, spaces } = await this.inSpace(space);
    const [rows, repoIds] = await Promise.all([
      this.db
        .selectFrom("tool_call")
        .select(LISTED)
        .where(inRead)
        .where((eb) =>
          eb(
            eb.refTuple("root", "tool", "created_at"),
            "in",
            eb
              .selectFrom("tool_call")
              .select(({ fn }) => [
                "root",
                "tool",
                fn.max("created_at").as("created_at"),
              ])
              .where(inRead)
              .groupBy(["root", "tool", "org_id"])
              .$asTuple("root", "tool", "created_at"),
          ),
        )
        .orderBy("created_at")
        .orderBy("id")
        .execute(),
      this.catalog.repoIdsByRoot(),
    ]);
    const spaceOf = (row: ListedRow): string | null =>
      spaces.get(row.org_id) ?? null;
    const last = new Map(
      rows.map((row) => [
        JSON.stringify([row.root, row.tool, spaceOf(row)]),
        row,
      ]),
    );
    return {
      calls: [...last.values()].flatMap((row) => {
        const repoId = repoIds.get(row.root);
        return repoId === undefined
          ? []
          : [{ repoId, orgId: spaceOf(row), call: this.listed(row) }];
      }),
    };
  }

  private async inSpace(read: SpaceRead): Promise<CallsInSpace> {
    const kept = await this.db
      .selectFrom("tool_call")
      .select("org_id")
      .distinct()
      .execute();
    const spaces = await this.tasks.spacesOf(kept.map(({ org_id }) => org_id));
    if (read.kind === "every") {
      return { where: (eb) => eb.lit(true), spaces };
    }
    const orgIds = [...spaces].flatMap(([orgId, space]) =>
      orgId !== null && isRead(read, space) ? [orgId] : [],
    );
    return {
      spaces,
      where: (eb) => {
        const ofOrgs =
          orgIds.length === 0 ? eb.lit(false) : eb("org_id", "in", orgIds);
        return read.orgId === null
          ? eb.or([eb("org_id", "is", null), ofOrgs])
          : ofOrgs;
      },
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
