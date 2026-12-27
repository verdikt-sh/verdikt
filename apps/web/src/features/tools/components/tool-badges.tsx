import type { ToolConfirm, ToolSummary, ToolTrust } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";
import { formatNames } from "~/lib/format";

function AsksBadge({ confirm }: { confirm: ToolConfirm }) {
  if (confirm === "none") return null;
  return confirm === "always" ? (
    <Badge
      variant="caution"
      title="An agent must ask you before each run. Your own runs never ask."
    >
      Asks first
    </Badge>
  ) : (
    <Badge
      variant="hint"
      title="An agent asks you once per task. Your own runs never ask."
    >
      Asks once
    </Badge>
  );
}

export function TrustBadge({ trust }: { trust: ToolTrust }) {
  if (trust === "trusted") return null;
  return trust === "new" ? (
    <Badge variant="hint" title="You have not trusted this script yet.">
      New
    </Badge>
  ) : (
    <Badge variant="hint" title="It changed since you last trusted it.">
      Changed
    </Badge>
  );
}

export function ToolBadges({ tool }: { tool: ToolSummary }) {
  const { hiddenIn } = tool;
  return (
    <>
      {tool.problem === null && <AsksBadge confirm={tool.confirm} />}
      <TrustBadge trust={tool.trust} />
      {hiddenIn.length > 0 && (
        <Badge
          variant="hint"
          title={`${formatNames(hiddenIn)} ${hiddenIn.length === 1 ? "has a tool" : "have tools"} of this name, used there instead.`}
        >
          Hidden
        </Badge>
      )}
    </>
  );
}
