import { TabLink } from "~/components/app-shell/tab-link";
import { StayText } from "~/components/stay-text";
import { Button } from "~/components/ui/button";
import { FileKindIcon } from "~/components/ui/document-thumbnail";
import { VersionMark } from "~/components/version-mark";
import type { FileOption } from "~/features/reader/hooks/use-file-search";
import { opensIn } from "~/features/reader/lib/reader-document";

type FileRowProps = {
  file: FileOption;
  open?: boolean;
  editorName: string;
  onOpen: (file: FileOption) => void;
  onOpened: () => void;
  onWarm: () => void;
  option?: { id: string; selected: boolean; onPoint: () => void };
};

type Run = { text: string; marked: boolean };

function runsOf(
  text: string,
  { positions, offset }: { positions: readonly number[]; offset: number },
): Run[] {
  const marked = new Set(positions.map((position) => position - offset));
  const runs: Run[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const isMarked = marked.has(index);
    const last = runs.at(-1);
    if (last?.marked === isMarked) last.text += text.charAt(index);
    else runs.push({ text: text.charAt(index), marked: isMarked });
  }
  return runs;
}

function Marked({
  text,
  positions,
  offset,
}: {
  text: string;
  positions: readonly number[];
  offset: number;
}) {
  return runsOf(text, { positions, offset }).map((run, index) =>
    run.marked ? <mark key={index}>{run.text}</mark> : run.text,
  );
}

function RowBody({
  file,
  editorName,
}: {
  file: FileOption;
  editorName: string;
}) {
  const nameStart = file.label.lastIndexOf("/") + 1;
  return (
    <>
      <FileKindIcon kind={file.icon} tone="muted" className="size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className="flex min-w-0 items-center gap-2 [&_mark]:bg-transparent [&_mark]:text-foreground"
          title={file.path}
        >
          <span className="min-w-0 truncate [&_mark]:font-semibold">
            <Marked
              text={file.label.slice(nameStart)}
              positions={file.positions}
              offset={nameStart}
            />
          </span>
          {nameStart > 0 && (
            <span className="min-w-0 shrink-100 truncate text-detail-muted [&_mark]:font-medium">
              <Marked
                text={file.label.slice(0, nameStart - 1)}
                positions={file.positions}
                offset={0}
              />
            </span>
          )}
          {file.document !== null && <VersionMark document={file.document} />}
        </span>
        {file.stay !== null && (
          <span className="truncate text-detail-muted">
            <StayText stay={file.stay} />
          </span>
        )}
      </span>
      {file.stay !== null && (
        <span className="shrink-0 text-detail-muted tabular-nums">
          {file.stay.size}
        </span>
      )}
      {file.age === null ? (
        file.target === "editor" && (
          <span className="shrink-0 text-detail-muted">
            {opensIn("editor", editorName)}
          </span>
        )
      ) : (
        <span className="shrink-0 text-detail-muted tabular-nums">
          {file.age}
        </span>
      )}
    </>
  );
}

export function FileRow({
  file,
  open = false,
  editorName,
  onOpen,
  onOpened,
  onWarm,
  option,
}: FileRowProps) {
  const choice =
    option === undefined
      ? {}
      : {
          role: "option",
          id: option.id,
          "aria-selected": option.selected,
          tabIndex: -1,
          onMouseMove: option.onPoint,
        };
  const variant = option === undefined ? "file-row" : "file-option";
  const size = file.stay === null ? "file-row" : "file-row-stay";
  const marks =
    option === undefined
      ? { "data-open": open ? "" : undefined }
      : { "data-selected": option.selected };
  const body = <RowBody file={file} editorName={editorName} />;
  if (file.target === "editor") {
    return (
      <Button
        variant={variant}
        size="file-row"
        {...choice}
        {...marks}
        onClick={() => {
          onOpen(file);
        }}
      >
        {body}
      </Button>
    );
  }
  return (
    <Button asChild variant={variant} size={size}>
      <TabLink
        path={file.path}
        {...choice}
        {...marks}
        onPointerEnter={onWarm}
        onFocus={onWarm}
        onClick={onOpened}
      >
        {body}
      </TabLink>
    </Button>
  );
}
