import { LinesChip } from "~/features/reader/components/lines-chip";
import { ViewSwitch } from "~/features/reader/components/view-switch";
import type { LineRange } from "~/features/reader/lib/line-range";
import type { ReaderView } from "~/features/reader/lib/reader-document";
import { documentFrameUrl } from "~/lib/host";

export type ShownKind = "markdown" | "html" | "text";

type ReaderHeaderProps = {
  path: React.ReactNode;
  kind: ShownKind;
  age: string;
  view: ReaderView;
  lines: LineRange | null;
  onViewChange: (view: ReaderView) => void;
  onClearLines: () => void;
  origin?: React.ReactNode;
  find?: React.ReactNode;
  copy?: React.ReactNode;
  link?: React.ReactNode;
  comments?: React.ReactNode;
  variant?: React.ReactNode;
  more?: React.ReactNode;
};

export function hasTwoViews(kind: ShownKind): boolean {
  return kind === "markdown" || (kind === "html" && documentFrameUrl !== null);
}

export function ReaderHeader({
  path,
  kind,
  age,
  view,
  lines,
  onViewChange,
  onClearLines,
  origin,
  find,
  copy,
  link,
  comments,
  variant,
  more,
}: ReaderHeaderProps) {
  return (
    <div
      data-slot="reader-header"
      className="@container flex h-header-row shrink-0 items-center gap-2 border-b pr-2 pl-4"
    >
      {lines !== null && <LinesChip lines={lines} onClear={onClearLines} />}
      {origin}
      <div className="flex min-w-0 flex-1 items-center gap-2 text-note-muted">
        {path}
        <span className="shrink-0 tabular-nums" title="Last written">
          {age}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {variant}
        {hasTwoViews(kind) && (
          <>
            <div className="mr-1 hidden @min-[560px]:flex">
              <ViewSwitch
                view={view}
                onViewChange={onViewChange}
                compact={false}
              />
            </div>
            <div className="flex @min-[560px]:hidden">
              <ViewSwitch view={view} onViewChange={onViewChange} compact />
            </div>
          </>
        )}
        {find}
        {copy}
        {link}
        {comments}
        {more}
      </div>
    </div>
  );
}
