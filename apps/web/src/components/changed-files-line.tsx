import type { ToolDiff } from "@repo/sdk";

import { changedFilesLine } from "~/lib/tool-approval";

type ChangedFilesLineProps = {
  script: string;
  diff: ToolDiff | null;
};

export function ChangedFilesLine({ script, diff }: ChangedFilesLineProps) {
  const line = changedFilesLine({ script, files: diff?.files ?? [] });
  return line === null ? null : (
    <p className="mb-2 text-note-muted wrap-anywhere">{line}</p>
  );
}
