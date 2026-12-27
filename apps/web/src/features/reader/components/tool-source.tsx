import type { ToolDetail } from "@repo/sdk";

import { CodeReader } from "~/features/reader/components/code-reader";
import type { LineRange } from "~/features/reader/lib/line-range";
import { fileNameOf } from "~/lib/script-file";
import type { ListedTool } from "~/lib/tool-ref";

export function ToolSource({
  listed: { tool, repoId },
  detail,
  lines,
}: {
  listed: ListedTool;
  detail: ToolDetail;
  lines: LineRange | null;
}) {
  return (
    <CodeReader
      document={{
        id: `tool:${repoId ?? "personal"}:${tool.name}`,
        name: fileNameOf(tool.file),
        path: tool.file,
        text: detail.source.trimEnd(),
        fingerprint: detail.approval.fingerprint,
      }}
      language={tool.language}
      lines={lines}
    />
  );
}
