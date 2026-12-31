import type { AutomationStart } from "@repo/sdk";

import { startWords } from "~/lib/schedule";

export function StartText({ starts }: { starts: AutomationStart }) {
  const words = startWords(starts);
  return (
    <span
      title={words}
      className={
        starts.kind === "tool"
          ? "block truncate font-mono text-row-muted"
          : "block truncate text-intro-muted"
      }
    >
      {words}
    </span>
  );
}
