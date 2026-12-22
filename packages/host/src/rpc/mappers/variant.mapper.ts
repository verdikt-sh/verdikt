import { GetVariantChangesQuery } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.query";
import type { GetVariantChangesResponseDto } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.response.dto";
import { GetVariantCompareQuery } from "@repo/core/modules/variant/queries/get-variant-compare/get-variant-compare.query";
import { GetVariantFileDiffQuery } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.query";
import type { GetVariantFileDiffResponseDto } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.response.dto";
import type {
  VariantChangesRead,
  VariantCompareInput,
  VariantDirInput,
  VariantFileChange,
  VariantDiffRead,
  VariantFileDiffInput,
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
    ref: changes.ref,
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
