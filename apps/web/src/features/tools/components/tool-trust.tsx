import type { ToolDetail } from "@repo/sdk";
import { use } from "react";

import { PageSection } from "~/components/app-shell/page";
import { RightPanelShown } from "~/components/app-shell/panel-slot";
import { ChangedFilesLine } from "~/components/changed-files-line";
import { ToolScriptCard } from "~/features/tools/components/tool-script-card";
import { LOADS_OUTSIDE } from "~/lib/tool-approval";

export function ToolTrust({ tool }: { tool: ToolDetail }) {
  const scriptShown = use(RightPanelShown);
  if (tool.trust === "trusted") return null;
  const { holdsMore, loadsOutside } = tool.approval;
  const card = (
    <>
      <ToolScriptCard tool={tool} />
      {loadsOutside && <p className="mt-2 text-note-muted">{LOADS_OUTSIDE}</p>}
    </>
  );
  if (tool.trust === "changed") {
    return (
      <PageSection
        title="What changed"
        titleRole="heading"
        description="since you last trusted it"
      >
        <ChangedFilesLine script={tool.script} diff={tool.approval.diff} />
        {card}
      </PageSection>
    );
  }
  if (scriptShown && !holdsMore && !loadsOutside) return null;
  return (
    <PageSection
      title="What you trust"
      titleRole="heading"
      description={holdsMore ? "the script and what it can load" : "the script"}
    >
      {card}
    </PageSection>
  );
}
