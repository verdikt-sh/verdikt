import { TriangleAlert } from "lucide-react";

import { StatusGlyph } from "~/components/status-glyph";
import {
  type AutomationsMark,
  RUNS_MARK_STATUS,
} from "~/features/sidebar/lib/automation-rows";
import { messageOf } from "~/lib/messages";

const NAMES = {
  asks: "MARK.ASKS",
  failed: "MARK.FAILED",
  working: "MARK.WORKING",
} as const;

export function WarningMark({ name }: { name: string }) {
  return (
    <span title={name} className="flex size-3.5 shrink-0">
      <TriangleAlert
        role="img"
        aria-label={name}
        className="size-3.5 text-warning"
      />
    </span>
  );
}

export function AutomationMark({ mark }: { mark: AutomationsMark }) {
  if (mark === "paused") {
    return <WarningMark name={messageOf("MARK.PAUSED_ONE").text} />;
  }
  if (mark === "stopped") {
    return <WarningMark name={messageOf("MARK.STOPPED_ONE").text} />;
  }
  return (
    <StatusGlyph
      status={RUNS_MARK_STATUS[mark]}
      name={messageOf(NAMES[mark]).text}
    />
  );
}
