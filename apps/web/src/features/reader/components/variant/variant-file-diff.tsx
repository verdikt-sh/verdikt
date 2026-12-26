import type { ScriptDiff } from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { ScriptLines } from "~/components/script-lines";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { messageOf } from "~/lib/messages";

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

function DiffBody({
  path,
  diff,
  layout,
}: {
  path: string;
  diff: ScriptDiff;
  layout: DiffLayout;
}) {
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

export function VariantFileDiff({
  path,
  diff,
  binary,
  heading = null,
}: {
  path: string;
  diff: ScriptDiff | null;
  binary: boolean;
  heading?: ReactNode;
}) {
  const [layout, setLayout] = useState<DiffLayout>("unified");
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2">
        {heading}
        {!binary && (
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
      {binary ? (
        <p className="py-3 text-row-muted">
          {messageOf("READER.VARIANT_BINARY", { file: path }).text}
        </p>
      ) : (
        diff !== null && <DiffBody path={path} diff={diff} layout={layout} />
      )}
    </div>
  );
}
