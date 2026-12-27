import type { ReactNode } from "react";

import type { ToolScript } from "~/features/reader/components/tool-script";
import { loadedCode, useLoadedCode } from "~/lib/loaded-code";

function toolScript(module: { ToolScript: typeof ToolScript }): ReactNode {
  return <module.ToolScript />;
}

const TOOL_SCRIPT = loadedCode(
  () => import("~/features/reader/components/tool-script").then(toolScript),
  "script reader",
);

export function ToolScriptContainer() {
  return useLoadedCode(TOOL_SCRIPT);
}
