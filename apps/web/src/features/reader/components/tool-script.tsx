import { useLayoutEffect, useRef } from "react";

import { useToolDetail } from "~/api/tool.queries";
import { PanelPortal } from "~/components/app-shell/panel-slot";
import { CodeReader } from "~/features/reader/components/code-reader";
import { toolRulesOf } from "~/features/reader/lib/tool-rules";
import { useToolOnScreen } from "~/hooks/use-tool-on-screen";
import { fileNameOf } from "~/lib/script-file";

const SEEN_FROM_THE_TOP = 16;

export function ToolScript() {
  const { listed } = useToolOnScreen();
  const detail = useToolDetail(
    listed === null ? null : { repoId: listed.repoId, name: listed.tool.name },
  );
  const frame = useRef<HTMLDivElement>(null);
  const fingerprint = detail?.approval.fingerprint ?? null;
  const lines = detail === null ? null : toolRulesOf(detail.source);
  const to = lines?.to ?? 0;
  useLayoutEffect(() => {
    if (fingerprint === null || to > SEEN_FROM_THE_TOP) return;
    frame.current?.querySelector('[role="document"]')?.scrollTo({ top: 0 });
  }, [fingerprint, to]);
  if (listed === null) return null;
  const { tool, repoId } = listed;
  const name = fileNameOf(tool.file);
  return (
    <>
      <PanelPortal>
        <span className="min-w-0 flex-1 truncate pl-1.5 text-item-title">
          {name}
        </span>
      </PanelPortal>
      <div ref={frame} className="flex min-h-0 flex-1 flex-col">
        {detail !== null && (
          <CodeReader
            document={{
              id: `tool:${repoId ?? "personal"}:${tool.name}`,
              name,
              path: tool.file,
              text: detail.source.trimEnd(),
              fingerprint: detail.approval.fingerprint,
            }}
            language={tool.language}
            lines={lines}
          />
        )}
      </div>
    </>
  );
}
