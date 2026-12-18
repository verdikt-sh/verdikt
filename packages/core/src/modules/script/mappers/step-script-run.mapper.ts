import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  type StepScriptDiff,
  StepScriptRunAggregate,
} from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";
import { isStepScriptEnding } from "@repo/core/modules/script/domain/step-script-run/step-script-run.types";
import { SCRIPT_LOG_JSON } from "@repo/core/modules/script/mappers/script-run.mapper";
import type { StepScriptRunTable } from "@repo/db/sqlite/tables/step-script-run.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const DIFF = versionedJson<StepScriptDiff>(
  z.object({
    added: z.number().int(),
    removed: z.number().int(),
    lines: z.array(
      z.object({
        change: z.enum(["same", "added", "removed"]),
        before: z.number().int().nullable(),
        after: z.number().int().nullable(),
        text: z.string(),
      }),
    ),
  }),
);

export class StepScriptRunMapper implements PersistenceMapper<
  StepScriptRunAggregate,
  StepScriptRunTable
> {
  public toDomain(row: Selectable<StepScriptRunTable>): StepScriptRunAggregate {
    const { ending } = row;
    return new StepScriptRunAggregate({
      id: row.id,
      props: {
        runId: row.run_id,
        seq: row.seq,
        round: row.round,
        taskId: row.task_id,
        script: row.script,
        status: row.status,
        ending: ending === null || !isStepScriptEnding(ending) ? null : ending,
        exitCode: row.exit_code,
        signal: row.signal,
        pathSeen: row.path_seen,
        missingCommand: row.missing_command,
        log: SCRIPT_LOG_JSON.parse(row.log),
        diff: row.diff === null ? null : DIFF.parse(row.diff),
        startedAt: row.started_at,
        endedAt: row.ended_at,
      },
      createdAt: row.started_at,
      updatedAt: row.ended_at ?? row.started_at,
    });
  }

  public toPersistence(
    run: StepScriptRunAggregate,
  ): Insertable<StepScriptRunTable> {
    return {
      id: run.id,
      run_id: run.runId,
      seq: run.seq,
      round: run.round,
      task_id: run.taskId,
      script: run.script,
      status: run.status,
      ending: run.ending,
      exit_code: run.exitCode,
      signal: run.signal,
      path_seen: run.pathSeen,
      missing_command: run.missingCommand,
      log: SCRIPT_LOG_JSON.stringify(run.log),
      diff: run.diff === null ? null : DIFF.stringify(run.diff),
      started_at: run.startedAt,
      ended_at: run.endedAt,
    };
  }
}
