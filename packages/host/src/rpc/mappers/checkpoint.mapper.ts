import { ReadPutBackCommand } from "@repo/core/modules/checkpoint/commands/read-put-back/read-put-back.command";
import { GetPutBackQuery } from "@repo/core/modules/checkpoint/queries/get-put-back/get-put-back.query";
import { WorkFromRunCommand } from "@repo/core/modules/flow/commands/work-from-run/work-from-run.command";
import { CountRunCodesQuery } from "@repo/core/modules/flow/queries/count-run-codes/count-run-codes.query";
import type { CountRunCodesResponseDto } from "@repo/core/modules/flow/queries/count-run-codes/count-run-codes.response.dto";
import { GetRestartCodeQuery } from "@repo/core/modules/flow/queries/get-restart-code/get-restart-code.query";
import type { GetRestartCodeResponseDto } from "@repo/core/modules/flow/queries/get-restart-code/get-restart-code.response.dto";
import { GetRunCodeFileQuery } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.query";
import type { GetRunCodeFileResponseDto } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.response.dto";
import { GetRunCodeQuery } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.query";
import type { GetRunCodeResponseDto } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.response.dto";
import { GetWorkFromQuery } from "@repo/core/modules/flow/queries/get-work-from/get-work-from.query";
import type { GetWorkFromResponseDto } from "@repo/core/modules/flow/queries/get-work-from/get-work-from.response.dto";
import { ListRunCodesQuery } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.query";
import type { ListRunCodesResponseDto } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.response.dto";
import {
  CHANGE_LETTERS,
  toDiffLine,
} from "@repo/host/rpc/mappers/file-diff.mapper";
import type {
  PutBackInput,
  PutBackRead,
  PutBackSeen,
  RestartCodeInput,
  RestartCodeRead,
  RunCodeCountsRead,
  RunCodeFileDiffRead,
  RunCodeFileInput,
  RunCodeInput,
  RunCodeRead,
  RunCodesInput,
  RunCodesRead,
  WorkedFrom,
  WorkFromInput,
  WorkFromViewRead,
} from "@repo/sdk/checkpoint";

export function toGetPutBackQuery(input: PutBackInput): GetPutBackQuery {
  return new GetPutBackQuery({ taskId: input.taskId });
}

export function toPutBackRead(putBack: boolean): PutBackRead {
  return { putBack };
}

export function toReadPutBackCommand(input: PutBackInput): ReadPutBackCommand {
  return new ReadPutBackCommand({ taskId: input.taskId });
}

export function toPutBackSeen(_seen: void): PutBackSeen {
  return { seen: true };
}

export function toListRunCodesQuery(input: RunCodesInput): ListRunCodesQuery {
  return new ListRunCodesQuery({ taskId: input.taskId });
}

export function toRunCodes(runs: ListRunCodesResponseDto): RunCodesRead {
  if (runs === null) return null;
  return {
    runs: runs.map((run) => ({
      runId: run.runId,
      beforeRestart: run.beforeRestart,
      branch: run.branch,
      source: run.source,
    })),
  };
}

export function toCountRunCodesQuery(input: RunCodesInput): CountRunCodesQuery {
  return new CountRunCodesQuery({ taskId: input.taskId });
}

export function toRunCodeCounts(
  runs: CountRunCodesResponseDto,
): RunCodeCountsRead {
  return {
    runs: runs.map((run) => ({
      runId: run.runId,
      beforeRestart: run.beforeRestart,
      files: run.files,
      added: run.added,
      removed: run.removed,
      uncommitted: run.uncommitted,
      documents: run.documents,
    })),
  };
}

export function toGetRunCodeQuery(input: RunCodeInput): GetRunCodeQuery {
  return new GetRunCodeQuery({
    taskId: input.taskId,
    runId: input.runId,
    beforeRestart: input.beforeRestart,
    against:
      input.against === null
        ? null
        : {
            runId: input.against.runId,
            beforeRestart: input.against.beforeRestart,
          },
  });
}

export function toRunCode(code: GetRunCodeResponseDto): RunCodeRead {
  if (code === null) return null;
  return {
    from: code.from,
    to: code.to,
    files: code.files.map((file) => ({
      path: file.path,
      change: CHANGE_LETTERS[file.change],
      added: file.added,
      removed: file.removed,
      committed: file.committed,
    })),
    documents: code.documents.map((document) => ({
      name: document.name,
      path: document.path,
      onDisk: document.onDisk,
    })),
  };
}

export function toGetRunCodeFileQuery(
  input: RunCodeFileInput,
): GetRunCodeFileQuery {
  return new GetRunCodeFileQuery({
    taskId: input.taskId,
    from: input.from,
    to: input.to,
    path: input.path,
  });
}

export function toRunCodeFileDiff(
  file: GetRunCodeFileResponseDto,
): RunCodeFileDiffRead {
  if (file === null) return null;
  return {
    kind: file.kind,
    diff:
      file.diff === null
        ? null
        : {
            added: file.diff.added,
            removed: file.diff.removed,
            lines: file.diff.lines.map(toDiffLine),
          },
  };
}

export function toGetRestartCodeQuery(
  input: RestartCodeInput,
): GetRestartCodeQuery {
  return new GetRestartCodeQuery({ runId: input.runId, index: input.index });
}

export function toRestartCode(
  code: GetRestartCodeResponseDto,
): RestartCodeRead {
  if (code === null) return null;
  return {
    branch: code.branch,
    created: code.created,
    blocked: code.blocked,
    isThere: code.isThere,
    after: code.after,
  };
}

export function toGetWorkFromQuery(input: WorkFromInput): GetWorkFromQuery {
  return new GetWorkFromQuery({
    taskId: input.taskId,
    runId: input.runId,
    beforeRestart: input.beforeRestart,
  });
}

export function toWorkFromView(code: GetWorkFromResponseDto): WorkFromViewRead {
  if (code === null) return null;
  return {
    branch: code.branch,
    created: code.created,
    blocked: code.blocked,
  };
}

export function toWorkFromRunCommand(input: WorkFromInput): WorkFromRunCommand {
  return new WorkFromRunCommand({
    taskId: input.taskId,
    runId: input.runId,
    beforeRestart: input.beforeRestart,
  });
}

export function toWorkedFrom(branch: string | null): WorkedFrom {
  return { branch };
}
