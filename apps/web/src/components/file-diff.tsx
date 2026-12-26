import type { ScriptDiff } from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { ScriptLines } from "~/components/script-lines";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { type MessageCode, messageOf } from "~/lib/messages";

export type UnshownFile = "binary" | "large" | "no-content" | "not-read";

const UNSHOWN = {
  binary: "FILE.BINARY",
  large: "FILE.TOO_LARGE_TO_COMPARE",
  "no-content": "FILE.NO_CONTENT",
  "not-read": "FILE.NOT_READ",
} as const satisfies Record<UnshownFile, MessageCode>;

type DiffLayout = "unified" | "split";

const LAYOUTS = [
  { layout: "unified", label: "Unified" },
  { layout: "split", label: "Split" },
] as const satisfies readonly { layout: DiffLayout; label: string }[];

function diffSideOf(diff: ScriptDiff, kept: "added" | "removed"): ScriptDiff {
  return {
    ...diff,
    lines: diff.lines.filter(
      (line) => line.change === "same" || line.change === kept,
    ),
  };
}

function SameLines({ path, diff }: { path: string; diff: ScriptDiff }) {
  const isEmpty = diff.lines.length === 0;
  return (
    <>
      <p className="text-row-muted">
        {
          messageOf(isEmpty ? "FILE.NO_LINE" : "FILE.SAME_LINES", {
            file: path,
          }).text
        }
      </p>
      {!isEmpty && <ScriptLines label={path} content="" diff={diff} />}
    </>
  );
}

function DiffBody({
  path,
  diff,
  layout,
}: {
  path: string;
  diff: ScriptDiff;
  layout: DiffLayout;
}) {
  if (diff.added + diff.removed === 0) {
    return <SameLines path={path} diff={diff} />;
  }
  return layout === "unified" ? (
    <ScriptLines label={path} content="" diff={diff} hunks />
  ) : (
    <div className="grid min-h-0 flex-1 grid-cols-2 gap-2">
      <ScriptLines
        label={`${path} before`}
        content=""
        diff={diffSideOf(diff, "removed")}
        hunks
      />
      <ScriptLines
        label={`${path} after`}
        content=""
        diff={diffSideOf(diff, "added")}
        hunks
      />
    </div>
  );
}

export function FileDiff({
  path,
  diff,
  unshown = null,
  heading = null,
}: {
  path: string;
  diff: ScriptDiff | null;
  unshown?: UnshownFile | null;
  heading?: ReactNode;
}) {
  const hasChanges = diff !== null && diff.added + diff.removed > 0;
  const [layout, setLayout] = useState<DiffLayout>("unified");
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2">
        {heading}
        {unshown === null && hasChanges && (
          <SegmentedControl
            size="label"
            aria-label="Layout"
            className="ml-auto"
          >
            {LAYOUTS.map((item) => (
              <SegmentedControlItem
                key={item.layout}
                size="label"
                aria-current={item.layout === layout ? "page" : undefined}
                onClick={() => {
                  setLayout(item.layout);
                }}
              >
                {item.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        )}
      </div>
      {unshown === null ? (
        diff !== null && <DiffBody path={path} diff={diff} layout={layout} />
      ) : (
        <p className="py-3 text-row-muted">
          {messageOf(UNSHOWN[unshown], { file: path }).text}
        </p>
      )}
    </div>
  );
}
