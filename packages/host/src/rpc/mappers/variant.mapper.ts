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
import { GetVariantFileDiffQuery } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.query";
import type { GetVariantFileDiffResponseDto } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.response.dto";
import { GetVariantStepQuery } from "@repo/core/modules/variant/queries/get-variant-step/get-variant-step.query";
import type { GetVariantStepResponseDto } from "@repo/core/modules/variant/queries/get-variant-step/get-variant-step.response.dto";
import type {
  VariantArtifact,
  VariantFileChange,
  VariantDiffRead,
  VariantFileDiffInput,
  VariantStepInput,
  VariantStepRead,
  ChooseVersionInput,
  LeftConflictRead,
  MergePutBack,
  TaskMergeInput,
  VersionChoice,
} from "@repo/sdk/variant";
import { variantDirIn, variantStepIn } from "@repo/sdk/variant-path";

const CHANGE_LETTERS: Record<
  GetVariantStepResponseDto["variants"][number]["files"][number]["change"],
  VariantFileChange
> = {
  added: "A",
  modified: "M",
  deleted: "D",
};

export function toGetVariantStepQuery(
  input: VariantStepInput,
): GetVariantStepQuery {
  return new GetVariantStepQuery({
    taskId: input.taskId,
    step: variantStepIn(input.step),
  });
}

function toVariantArtifact(artifact: VariantArtifact): VariantArtifact {
  return {
    name: artifact.name,
    path: artifact.path,
    bytes: artifact.bytes,
    at: artifact.at,
  };
}

export function toVariantStep(
  step: GetVariantStepResponseDto | null,
): VariantStepRead {
  if (step === null) return null;
  return {
    fromStart: step.fromStart,
    variants: step.variants.map((variant) => ({
      slug: variant.slug,
      added: variant.added,
      removed: variant.removed,
      files: variant.files.map((file) => ({
        path: file.path,
        change: CHANGE_LETTERS[file.change],
        added: file.added,
        removed: file.removed,
      })),
      artifacts: variant.artifacts.map(toVariantArtifact),
    })),
    documents: step.documents.map(toVariantArtifact),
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
