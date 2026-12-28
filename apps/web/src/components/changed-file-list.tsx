import type { VariantChangedFile } from "@repo/sdk/variant";
import { useState } from "react";

import { ChangeCounts } from "~/components/change-counts";
import { Button } from "~/components/ui/button";
import { VirtualList } from "~/components/virtual-list";

type ChangedFile = VariantChangedFile & { committed?: boolean | null };

const FILE_ROW_HEIGHT = 28;

function fileKey(file: ChangedFile): string {
  return file.path;
}

function fileRowHeight(): number {
  return FILE_ROW_HEIGHT;
}

function ChangedFileRow({
  file,
  selected,
  onSelect,
  onFocus,
}: {
  file: ChangedFile;
  selected: boolean;
  onSelect: () => void;
  onFocus: () => void;
}) {
  return (
    <Button
      variant="file-band"
      size="file-band"
      aria-pressed={selected}
      onClick={onSelect}
      onFocus={onFocus}
    >
      <span className="w-3 shrink-0 font-mono text-detail-muted">
        {file.change}
      </span>
      <span className="truncate font-mono">{file.path}</span>
      {file.committed === false && (
        <span className="shrink-0 text-detail-muted">not committed</span>
      )}
      {file.added === null || file.removed === null ? (
        <span className="ml-auto shrink-0 text-detail-muted">binary</span>
      ) : (
        <ChangeCounts
          added={file.added}
          removed={file.removed}
          className="ml-auto"
        />
      )}
    </Button>
  );
}

export function ChangedFileList({
  files,
  selected,
  scrollParent,
  onSelect,
}: {
  files: readonly ChangedFile[];
  selected: string | null;
  scrollParent: HTMLElement | null;
  onSelect: (path: string) => void;
}) {
  const [focused, setFocused] = useState<string | null>(null);
  return (
    <VirtualList
      scrollParent={scrollParent}
      rows={files}
      rowKey={fileKey}
      rowHeight={fileRowHeight}
      keepMounted={[selected, focused].filter((path) => path !== null)}
      keepVisible={null}
      renderRow={(file) => (
        <ChangedFileRow
          file={file}
          selected={file.path === selected}
          onSelect={() => {
            onSelect(file.path);
          }}
          onFocus={() => {
            setFocused(file.path);
          }}
        />
      )}
    />
  );
}
