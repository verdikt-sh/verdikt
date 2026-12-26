import type { FlowDetail, LaunchFrom } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import {
  filesDiffer,
  localNoteOf,
  localSourceOf,
  offersLocal,
  shortSourceOf,
} from "~/lib/flow-launch-from";
import { flowSearchOf } from "~/lib/flow-search";
import type { StartAsk } from "~/lib/start-ask";

type RunFromProps = {
  flow: FlowDetail;
  from: LaunchFrom;
  start: StartAsk;
  onChange: (from: LaunchFrom) => void;
};

export function RunFrom({ flow, from, start, onChange }: RunFromProps) {
  if (!offersLocal(flow) || flow.source === null || flow.local === null) {
    return null;
  }
  const note = localNoteOf(flow, from);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-note-muted">Run from</span>
        <SegmentedControl
          size="label"
          aria-label="Run from"
          className="max-w-full flex-wrap"
        >
          <SegmentedControlItem
            type="button"
            size="label"
            className="max-w-full whitespace-nowrap"
            aria-current={from === "base" ? "page" : undefined}
            onClick={() => {
              onChange("base");
            }}
          >
            <span className="truncate font-mono">
              {shortSourceOf(flow.source)}
            </span>
          </SegmentedControlItem>
          <SegmentedControlItem
            type="button"
            size="label"
            className="max-w-full whitespace-nowrap"
            aria-current={from === "local" ? "page" : undefined}
            onClick={() => {
              onChange("local");
            }}
          >
            <span className="truncate">
              <span className="font-mono">{localSourceOf(flow.local)}</span> ·{" "}
              {filesDiffer(flow.local.files)}
            </span>
          </SegmentedControlItem>
        </SegmentedControl>
        <Link
          to="/flows/$flowId"
          params={{ flowId: flow.id }}
          search={flowSearchOf(start)}
          className="text-note-muted underline underline-offset-4 hover:text-foreground"
        >
          See what differs
        </Link>
      </div>
      {note !== null && (
        <p role="status" className="text-note-muted">
          {note}
        </p>
      )}
    </div>
  );
}
