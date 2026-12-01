import { FileRow } from "~/features/reader/components/files/file-row";
import {
  type FileOption,
  type FileSearchState,
  optionId,
} from "~/features/reader/hooks/use-file-search";
import { formatCount } from "~/lib/count";

const SHOWN = 60;

type FileGroupsProps = {
  listId: string;
  search: FileSearchState;
  editorName: string;
  onOpen: (file: FileOption) => void;
  onOpened: () => void;
  onWarm: () => void;
};

export function NoDocumentsYet() {
  return (
    <p className="px-2 py-3 text-row-muted">
      No documents yet. Claude writes them to{" "}
      <code className="font-mono">.verdikt/tasks/</code>.
    </p>
  );
}

export function GroupTitle({
  title,
  count,
}: {
  title: string;
  count: number | null;
}) {
  return (
    <div role="presentation" className="flex items-center px-1 pt-4 pb-1">
      <span className="text-menu-label-muted">{title}</span>
      {count !== null && (
        <span className="ml-1.5 text-chip text-muted-foreground/70 tabular-nums">
          {formatCount(count)}
        </span>
      )}
    </div>
  );
}

export function FileGroups({
  listId,
  search,
  editorName,
  onOpen,
  onOpened,
  onWarm,
}: FileGroupsProps) {
  const { artifacts, worktree, total, selected, searched } = search;
  const row = (file: FileOption, index: number) => (
    <FileRow
      key={`${index < artifacts.length ? "artifact" : "worktree"}:${file.path}`}
      file={file}
      editorName={editorName}
      onOpen={onOpen}
      onOpened={onOpened}
      onWarm={onWarm}
      option={{
        id: optionId(listId, index),
        selected: index === selected,
        onPoint: () => {
          search.select(index);
        },
      }}
    />
  );
  return (
    <div role="listbox" aria-label="Files">
      {artifacts.length > 0 && (
        <GroupTitle title="Artifacts" count={artifacts.length} />
      )}
      {artifacts.map((file, index) => row(file, index))}
      {worktree.length > 0 && <GroupTitle title="Worktree" count={total} />}
      {worktree.map((file, index) => row(file, artifacts.length + index))}
      {total > SHOWN && (
        <p role="presentation" className="px-2 pt-2 text-note-muted">
          {formatCount(total - SHOWN)} more. Keep typing to narrow them down.
        </p>
      )}
      {artifacts.length + worktree.length === 0 && (
        <p role="presentation" className="px-2 py-3 text-row-muted">
          {`No file name matches "${searched}".`}
        </p>
      )}
    </div>
  );
}
