import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  isScriptFailure,
  type ScriptLog,
  ScriptRunAggregate,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { isScriptName } from "@repo/core/modules/script/script.config";
import type { ScriptRunTable } from "@repo/db/sqlite/tables/script-run.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

export const SCRIPT_LOG_JSON = versionedJson<ScriptLog>(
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

export class ScriptRunMapper implements PersistenceMapper<
  ScriptRunAggregate,
  ScriptRunTable
> {
  public toDomain(row: Selectable<ScriptRunTable>): ScriptRunAggregate {
    const { script, failure } = row;
    if (!isScriptName(script)) {
      throw new ArgumentInvalidException(`no script is called ${script}`);
    }
    return new ScriptRunAggregate({
      id: row.id,
      props: {
        taskId: row.task_id,
        script,
        status: row.status,
        failure: failure === null || !isScriptFailure(failure) ? null : failure,
        exitCode: row.exit_code,
        signal: row.signal,
        fingerprint: row.fingerprint,
        startedAt: row.started_at,
        endedAt: row.ended_at,
        pathSeen: row.path_seen,
        log: row.log === null ? null : SCRIPT_LOG_JSON.parse(row.log),
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(run: ScriptRunAggregate): Insertable<ScriptRunTable> {
    return {
      id: run.id,
      task_id: run.taskId,
      script: run.script,
      status: run.status,
      failure: run.failure,
      exit_code: run.exitCode,
      signal: run.signal,
      fingerprint: run.fingerprint,
      started_at: run.startedAt,
      ended_at: run.endedAt,
      path_seen: run.pathSeen,
      log: run.log === null ? null : SCRIPT_LOG_JSON.stringify(run.log),
      created_at: run.createdAt,
      updated_at: run.updatedAt,
    };
  }
}
