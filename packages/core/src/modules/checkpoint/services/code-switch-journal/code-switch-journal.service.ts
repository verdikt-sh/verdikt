import { Inject, Injectable } from "@nestjs/common";
import {
  CHECKPOINT_DB,
  type CheckpointDb,
} from "@repo/core/modules/checkpoint/database/checkpoint.tables";
import type {
  CodeSwitch,
  CodeSwitchState,
  CodeSwitchWritten,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { CodeSwitchTable } from "@repo/db/sqlite/tables/code-switch.table";
import type { Selectable } from "kysely";

const OWNER = /^(?<runId>[^#]+)(?:#(?<former>r\d+-\d+)#(?<playedAs>\d+))?$/u;

function ownerOf({
  runId,
  restart,
}: Pick<CodeSwitch, "runId" | "restart">): string | null {
  return runId === null || restart === null
    ? runId
    : [runId, restart.former, String(restart.playedAs)].join("#");
}

function ownerIn(
  written: string | null,
): Pick<CodeSwitch, "runId" | "restart"> {
  const {
    runId = written,
    former = null,
    playedAs = null,
  } = OWNER.exec(written ?? "")?.groups ?? {};
  return {
    runId,
    restart: former === null ? null : { former, playedAs: Number(playedAs) },
  };
}

function switchOf(row: Selectable<CodeSwitchTable>): CodeSwitchWritten {
  return {
    taskId: row.task_id,
    ...ownerIn(row.run_id),
    state: row.state === "undone" ? "undone" : "under-way",
    fromBranch: row.from_branch,
    toBranch: row.to_branch,
    created: row.created,
    now: row.now_commit,
    target: row.target_commit,
    since: row.created_at,
  };
}

@Injectable()
export class CodeSwitchJournalService {
  public constructor(
    @Inject(CHECKPOINT_DB) private readonly db: CheckpointDb,
    private readonly clock: ClockService,
  ) {}

  public async underWay(): Promise<CodeSwitchWritten[]> {
    const rows = await this.db
      .selectFrom("code_switch")
      .selectAll()
      .where("state", "=", "under-way")
      .orderBy("created_at")
      .execute();
    return rows.map(switchOf);
  }

  public async of(taskId: string): Promise<CodeSwitchWritten | null> {
    const row = await this.db
      .selectFrom("code_switch")
      .selectAll()
      .where("task_id", "=", taskId)
      .executeTakeFirst();
    return row === undefined ? null : switchOf(row);
  }

  public async write({ taskId, ...one }: CodeSwitch): Promise<void> {
    const at = this.clock.now();
    const row = {
      run_id: ownerOf(one),
      state: one.state,
      from_branch: one.fromBranch,
      to_branch: one.toBranch,
      created: one.created,
      now_commit: one.now,
      target_commit: one.target,
      created_at: at,
      updated_at: at,
    };
    await this.db
      .insertInto("code_switch")
      .values({ task_id: taskId, ...row })
      .onConflict((conflict) => conflict.column("task_id").doUpdateSet(row))
      .execute();
  }

  public async becomes(taskId: string, state: CodeSwitchState): Promise<void> {
    await this.db
      .updateTable("code_switch")
      .set({ state, updated_at: this.clock.now() })
      .where("task_id", "=", taskId)
      .execute();
  }

  public async forget(taskId: string): Promise<void> {
    await this.db
      .deleteFrom("code_switch")
      .where("task_id", "=", taskId)
      .execute();
  }
}
