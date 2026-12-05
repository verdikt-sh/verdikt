import type { TerminalSize } from "@repo/sdk";
import type { TerminalHandle } from "@repo/sdk/terminal-channel";

import { keptGrid } from "~/features/terminal/lib/xterm-keep";
import { endWaking } from "~/hooks/use-session-waking";
import { openHostTerminal } from "~/lib/host";

const FIRST_GRID: TerminalSize = { cols: 80, rows: 24 };

export function claudeOf(sessionId: string): () => Promise<TerminalHandle> {
  return async () => {
    try {
      return await openHostTerminal({
        program: "claude",
        sessionId,
        taskId: null,
        cwd: null,
        ...(keptGrid(sessionId) ?? FIRST_GRID),
      });
    } catch (error) {
      endWaking(sessionId);
      throw error;
    }
  };
}
