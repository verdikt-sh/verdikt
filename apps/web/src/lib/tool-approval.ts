import { formatNames } from "~/lib/format";

export const LOADS_OUTSIDE =
  "It loads files outside .verdikt/tools, which this does not cover.";

export function shownApproval(content: string): string {
  return content.slice(content.indexOf("\n") + 1);
}

export function changedFilesLine({
  script,
  files,
}: {
  script: string;
  files: readonly string[];
}): string | null {
  return files.every((file) => file === script)
    ? null
    : `In ${formatNames(files)}`;
}
