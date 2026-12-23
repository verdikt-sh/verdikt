import { Pause } from "lucide-react";

import { StatusGlyph } from "~/components/status-glyph";
import { cn } from "~/lib/cn";
import type { RunLook } from "~/lib/run-status";
import { ROLE_CLASSES } from "~/lib/session-status";

export function RunGlyph({ look }: { look: RunLook }) {
  if (look.glyph !== "paused") {
    return <StatusGlyph status={look.glyph} name={look.label} />;
  }
  return (
    <span
      role="img"
      aria-label={look.label}
      title={look.label}
      className={cn(
        "inline-grid size-3.5 shrink-0 place-items-center",
        ROLE_CLASSES[look.current],
      )}
    >
      <Pause aria-hidden="true" className="size-3.5" />
    </span>
  );
}
