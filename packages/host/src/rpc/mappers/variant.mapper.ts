import {
  ChooseVersionCommand,
  type VersionChoiceOutcome,
} from "@repo/core/modules/variant/commands/choose-version/choose-version.command";
import {
  type MergePutBack as MergePutBackAnswer,
  PutBackMergeCommand,
} from "@repo/core/modules/variant/commands/put-back-merge/put-back-merge.command";
import { GetLeftConflictQuery } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.query";
import type { GetLeftConflictResponseDto } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.response.dto";
import { GetVariantChangesQuery } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.query";
import type { GetVariantChangesResponseDto } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.response.dto";
import { GetVariantCompareQuery } from "@repo/core/modules/variant/queries/get-variant-compare/get-variant-compare.query";
import { GetVariantFileDiffQuery } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.query";
import type { GetVariantFileDiffResponseDto } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.response.dto";
import type {
  ChooseVersionInput,
  LeftConflictRead,
  MergePutBack,
  TaskMergeInput,
  VariantChangesRead,
  VariantCompareInput,
  VariantDirInput,
  VariantFileChange,
  VariantDiffRead,
  VariantFileDiffInput,
  VersionChoice,
} from "@repo/sdk/variant";
import { variantDirIn, variantFileIn } from "@repo/sdk/variant-path";

const CHANGE_LETTERS: Record<
  GetVariantChangesResponseDto["files"][number]["change"],
  VariantFileChange
> = {
  added: "A",
  modified: "M",
  deleted: "D",
};

export function toGetVariantChangesQuery(
  input: VariantDirInput,
): GetVariantChangesQuery {
  return new GetVariantChangesQuery({
    taskId: input.taskId,
    dir: variantDirIn(input.dir),
  });
}

export function toVariantChanges(
  changes: GetVariantChangesResponseDto | null,
): VariantChangesRead {
  if (changes === null) return null;
  return {
    added: changes.added,
    removed: changes.removed,
    files: changes.files.map((file) => ({
      path: file.path,
      change: CHANGE_LETTERS[file.change],
      added: file.added,
      removed: file.removed,
    })),
    artifacts: changes.artifacts.map((artifact) => ({
      name: artifact.name,
      path: artifact.path,
      bytes: artifact.bytes,
      at: artifact.at,
    })),
  };
}

export function toGetVariantFileDiffQuery(
  input: VariantFileDiffInput,
): GetVariantFileDiffQuery {
  return new GetVariantFileDiffQuery({
    taskId: input.taskId,
    dir: variantDirIn(input.dir),
    path: input.path,
  });
}

export function toGetVariantCompareQuery(
  input: VariantCompareInput,
): GetVariantCompareQuery {
  return new GetVariantCompareQuery({
    taskId: input.taskId,
    left: variantFileIn(input.left),
    right: variantFileIn(input.right),
  });
}

export function toVariantDiff(
  diff: GetVariantFileDiffResponseDto | null,
): VariantDiffRead {
  if (diff === null) return null;
  return {
    added: diff.added,
    removed: diff.removed,
    lines: diff.lines.map((line) => ({
      change: line.change,
      before: line.before,
      after: line.after,
      text: line.text,
    })),
  };
}

export function toGetLeftConflictQuery(
  input: TaskMergeInput,
): GetLeftConflictQuery {
  return new GetLeftConflictQuery({ taskId: input.taskId });
}

export function toLeftConflict(
  conflict: GetLeftConflictResponseDto | null,
): LeftConflictRead {
  if (conflict === null) return null;
  return { files: conflict.files, restorable: conflict.restorable };
}

export function toPutBackMergeCommand(
  input: TaskMergeInput,
): PutBackMergeCommand {
  return new PutBackMergeCommand({ taskId: input.taskId });
}

export function toMergePutBack(answer: MergePutBackAnswer): MergePutBack {
  return {
    outcome: answer.outcome,
    kept:
      answer.kept === null
        ? null
        : { paths: answer.kept.paths, commit: answer.kept.commit },
  };
}

export function toChooseVersionCommand(
  input: ChooseVersionInput,
): ChooseVersionCommand {
  return new ChooseVersionCommand({
    runId: input.runId,
    seq: input.seq,
    lane: input.lane,
    path: input.path,
    version: input.version,
  });
}

export function toVersionChoice(outcome: VersionChoiceOutcome): VersionChoice {
  return { outcome };
}
