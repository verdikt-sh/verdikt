import { LinesChip } from "~/features/reader/components/lines-chip";
import { ViewSwitch } from "~/features/reader/components/view-switch";
import { folderOf } from "~/features/reader/lib/file-path";
import type { LineRange } from "~/features/reader/lib/line-range";
import type { ReaderView } from "~/features/reader/lib/reader-document";
import { documentFrameUrl } from "~/lib/host";

export type ShownKind = "markdown" | "html" | "text";

export type DocumentListing = "task-folder" | "added" | "worktree";

type ReaderHeaderProps = {
  path: string;
  kind: ShownKind;
  listing: DocumentListing | null;
  age: string;
  view: ReaderView;
  lines: LineRange | null;
  onViewChange: (view: ReaderView) => void;
  onClearLines: () => void;
  find?: React.ReactNode;
  zoom?: React.ReactNode;
  addToDocuments?: React.ReactNode;
  copy?: React.ReactNode;
  comments?: React.ReactNode;
  more?: React.ReactNode;
  origin?: React.ReactNode;
};

function whereOf(kind: ShownKind, listing: "added" | "worktree"): string {
  if (listing === "added") return "Added to artifacts";
  return kind === "text" ? "In the worktree · Read only" : "In the worktree";
}

function Where({
  kind,
  listing,
  origin,
}: {
  kind: ShownKind;
  listing: DocumentListing | null;
  origin: React.ReactNode;
}) {
  const where =
    origin ??
    (listing === null || listing === "task-folder" ? null : (
      <span className="hidden truncate @min-[520px]:inline">
        {whereOf(kind, listing)}
      </span>
    ));
  if (where === null) return null;
  return (
    <>
      <span className="hidden shrink-0 text-muted-foreground/50 @min-[520px]:inline">
        ·
      </span>
      {where}
    </>
  );
}

export function ReaderHeader({
  path,
  kind,
  listing,
  age,
  view,
  lines,
  onViewChange,
  onClearLines,
  find,
  zoom,
  addToDocuments,
  copy,
  comments,
  more,
  origin,
}: ReaderHeaderProps) {
  const folder = folderOf(path);
  return (
    <div className="@container flex h-10 shrink-0 items-center gap-2 border-b pr-2 pl-4">
      {lines !== null && <LinesChip lines={lines} onClear={onClearLines} />}
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-note-muted">
        {folder !== "" && (
          <>
            <span
              className="hidden min-w-0 shrink-100 truncate font-mono @min-[430px]:inline"
              title={path}
            >
              {folder}
            </span>
            <span className="hidden shrink-0 text-muted-foreground/50 @min-[430px]:inline">
              ·
            </span>
          </>
        )}
        <span
          className="hidden shrink-0 tabular-nums @min-[380px]:inline"
          title="Last written"
        >
          {age}
        </span>
        <Where kind={kind} listing={listing} origin={origin} />
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {zoom}
        {(kind === "markdown" ||
          (kind === "html" && documentFrameUrl !== null)) && (
          <>
            <div className="mr-1 hidden @min-[430px]:flex">
              <ViewSwitch
                view={view}
                onViewChange={onViewChange}
                compact={false}
              />
            </div>
            <div className="flex @min-[430px]:hidden">
              <ViewSwitch view={view} onViewChange={onViewChange} compact />
            </div>
          </>
        )}
        {find}
        {addToDocuments}
        {copy}
        {comments}
        {more}
      </div>
    </div>
  );
}
