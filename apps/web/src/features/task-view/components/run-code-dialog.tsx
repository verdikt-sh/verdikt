import type { PlayedRun, RunCode, RunDocument } from "@repo/sdk/checkpoint";
import { useState } from "react";

import { useRunCode, useRunCodeFile } from "~/api/run-code.queries";
import { ChangedFileList } from "~/components/changed-file-list";
import { FileDiff, type UnshownFile } from "~/components/file-diff";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "~/components/ui/dialog";
import { FileKindIcon } from "~/components/ui/document-thumbnail";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { VirtualList } from "~/components/virtual-list";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { formatCount } from "~/lib/format";
import { iconKindOf } from "~/lib/icon-kind";
import { messageOf } from "~/lib/messages";
import { playedRunKeyOf, type TitledRun } from "~/lib/played-run";

type AgainstProps = {
  against: PlayedRun | null;
  others: readonly TitledRun[];
  onAgainst: (against: PlayedRun | null) => void;
};

const SINCE_START = "start";

const DOCUMENT_ROW_HEIGHT = 28;

function AgainstSelect({ against, others, onAgainst }: AgainstProps) {
  return (
    <Select
      value={against === null ? SINCE_START : playedRunKeyOf(against)}
      onValueChange={(value) => {
        const run = others.find(({ key }) => key === value);
        onAgainst(
          run === undefined
            ? null
            : { runId: run.runId, beforeRestart: run.beforeRestart },
        );
      }}
    >
      <SelectTrigger size="sm" aria-label="Compared with">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        <SelectItem value={SINCE_START}>Since the start of the task</SelectItem>
        {others.map(({ key, title }) => (
          <SelectItem key={key} value={key}>
            Compared with {title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ListHeading({ title, count }: { title: string; count: number }) {
  return (
    <p className="pb-1 text-label">
      {title} <span className="tabular-nums">{formatCount(count)}</span>
    </p>
  );
}

function documentKey(document: RunDocument): string {
  return document.path;
}

function documentRowHeight(): number {
  return DOCUMENT_ROW_HEIGHT;
}

function RunDocuments({
  documents,
  selected,
  scrollParent,
  onOpen,
}: {
  documents: readonly RunDocument[];
  selected: string | null;
  scrollParent: HTMLElement | null;
  onOpen: (document: RunDocument) => void;
}) {
  const [focused, setFocused] = useState<string | null>(null);
  if (documents.length === 0) return null;
  return (
    <section aria-label="Documents">
      <ListHeading title="Documents" count={documents.length} />
      <VirtualList
        scrollParent={scrollParent}
        rows={documents}
        rowKey={documentKey}
        rowHeight={documentRowHeight}
        keepMounted={[selected, focused].filter((path) => path !== null)}
        keepVisible={null}
        renderRow={(document) => (
          <Button
            variant="file-band"
            size="file-band"
            aria-pressed={
              document.onDisk === null ? document.path === selected : undefined
            }
            onClick={() => {
              onOpen(document);
            }}
            onFocus={() => {
              setFocused(document.path);
            }}
          >
            <FileKindIcon
              kind={iconKindOf(document.path)}
              tone="current"
              className="size-3.5 shrink-0"
            />
            <span className="truncate">{document.name}</span>
          </Button>
        )}
      />
    </section>
  );
}

function unshownOf(kind: UnshownFile | "lines" | null): UnshownFile | null {
  if (kind === null) return "not-read";
  return kind === "lines" ? null : kind;
}

function ShownFile({
  taskId,
  code,
  path,
}: {
  taskId: string;
  code: RunCode;
  path: string;
}) {
  const file = useRunCodeFile({ taskId, from: code.from, to: code.to, path });
  const heading = (
    <span className="min-w-0 font-mono text-item break-all">{path}</span>
  );
  if (file.loading) {
    return (
      <>
        <div className="flex min-h-7 items-center">{heading}</div>
        <LoadingIndicator />
      </>
    );
  }
  return (
    <FileDiff
      path={path}
      diff={file.data?.diff ?? null}
      unshown={unshownOf(file.data?.kind ?? null)}
      heading={heading}
    />
  );
}

function readableIn(code: RunCode, picked: string | null): string | null {
  const readable = [
    ...code.files,
    ...code.documents.filter(({ onDisk }) => onDisk === null),
  ];
  return (
    readable.find(({ path }) => path === picked)?.path ??
    code.files[0]?.path ??
    null
  );
}

function CodeLists({
  code,
  selected,
  onPick,
  onLeave,
}: {
  code: RunCode;
  selected: string | null;
  onPick: (path: string) => void;
  onLeave: () => void;
}) {
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  const showInReader = useShowInReader();
  const open = ({ path, onDisk }: RunDocument) => {
    if (onDisk === null) {
      onPick(path);
      return;
    }
    onLeave();
    showInReader({ path: onDisk });
  };
  return (
    <div
      ref={setScroll}
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto"
    >
      {code.files.length > 0 && (
        <section aria-label="Changed files">
          <ListHeading title="Changed files" count={code.files.length} />
          <ChangedFileList
            files={code.files}
            selected={selected}
            scrollParent={scroll}
            onSelect={onPick}
          />
        </section>
      )}
      <RunDocuments
        documents={code.documents}
        selected={selected}
        scrollParent={scroll}
        onOpen={open}
      />
    </div>
  );
}

export function RunCodeDialog({
  taskId,
  run: { runId, beforeRestart, title },
  branch,
  against,
  others,
  onAgainst,
  returnFocusTo,
  onClose,
}: AgainstProps & {
  taskId: string;
  run: TitledRun;
  branch: string | null;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const code = useRunCode({ taskId, runId, beforeRestart, against });
  const compared = against === null ? null : playedRunKeyOf(against);
  const other = others.find(({ key }) => key === compared)?.title ?? null;
  const selected = code.data === null ? null : readableIn(code.data, picked);
  const empty =
    other === null
      ? messageOf("RUN_CODE.UNCHANGED", { run: title }).text
      : messageOf("RUN_CODE.SAME", { run: title, other }).text;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="code" returnFocusTo={returnFocusTo}>
        <div className="pt-4 pr-12 pl-5">
          <DialogTitle size="code">Code of {title}</DialogTitle>
          <DialogDescription size="code">
            Read only
            {branch !== null && (
              <>
                , on <span className="font-mono text-command">{branch}</span>
              </>
            )}
          </DialogDescription>
        </div>
        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-5 pt-4 pb-5 sm:grid-cols-[minmax(0,320px)_minmax(0,1fr)] sm:grid-rows-[minmax(0,1fr)]">
          <div className="flex min-h-0 min-w-0 flex-col gap-3">
            <AgainstSelect
              against={against}
              others={others}
              onAgainst={onAgainst}
            />
            {code.data !== null && (
              <CodeLists
                code={code.data}
                selected={selected}
                onPick={setPicked}
                onLeave={onClose}
              />
            )}
          </div>
          <div className="flex min-h-0 min-w-0 flex-col [--code:var(--popover)]">
            {code.loading && <LoadingIndicator />}
            {!code.loading && code.data === null && (
              <p role="alert" className="py-1 text-row-muted">
                {messageOf("RUN_CODE.NOT_READ", { run: title }).text}
              </p>
            )}
            {code.data !== null && selected === null && (
              <p className="py-1 text-row-muted">{empty}</p>
            )}
            {code.data !== null && selected !== null && (
              <ShownFile taskId={taskId} code={code.data} path={selected} />
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
