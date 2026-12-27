import type { ToolDetail } from "@repo/sdk";

import { authorOf, ScriptToTrustCard } from "~/components/script-to-trust-card";
import { shownApproval } from "~/lib/tool-approval";

export function ToolScriptCard({ tool }: { tool: ToolDetail }) {
  return (
    <ScriptToTrustCard
      script={tool.script}
      trust={tool.trust}
      content={shownApproval(tool.approval.content)}
      diff={tool.approval.diff}
      end={authorOf(tool)}
    />
  );
}
