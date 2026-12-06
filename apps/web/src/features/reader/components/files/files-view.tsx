import type { Document } from "@repo/sdk";
import { useId, useState } from "react";

import { LoadingIndicator } from "~/components/loading-indicator";
import { VirtualList } from "~/components/virtual-list";
import {
  useFollowWorktreeFiles,
  useListWorktreeFilesAgain,
  useWorktreeSize,
} from "~/features/reader/api/file.queries";
import {
  FileGroups,
  GroupTitle,
  NoDocumentsYet,
} from "~/features/reader/components/files/file-groups";
import { FileRow } from "~/features/reader/components/files/file-row";
import { FileRowMenu } from "~/features/reader/components/files/file-row-menu";
import { SearchField } from "~/features/reader/components/files/search-field";
import type { DocumentDeletion } from "~/features/reader/hooks/use-document-deletion";
import {
  type FileOption,
  optionId,
  type TaskFile,
  useFileSearch,
} from "~/features/reader/hooks/use-file-search";
import { useOpenFile } from "~/features/reader/hooks/use-open-file";
import { editorLabel } from "~/features/reader/lib/opens-where";
import { useOpenInEditor } from "~/hooks/use-open-path";
import { formatAge } from "~/lib/age";
import { formatCount } from "~/lib/count";
import { MESSAGES } from "~/lib/messages";

type FilesViewProps = {
  taskId: string;
  worktreePath: string | null;
  documents: readonly Document[] | null;
  failed: boolean;
  openTabs: readonly string[];
  readAt: Date;
  onWarm: () => void;
  onOpened?: () => void;
  header?: React.ReactNode;
  below?: React.ReactNode;
  deletion?: DocumentDeletion | undefined;
  keepsQuery?: boolean;
};

type RowsProps = {
  files: readonly FileOption[];
  openTabs: readonly string[];
  editorName: string;
  scrollParent: HTMLElement | null;
  onOpen: (file: FileOption) => void;
  onOpened: () => void;
  onWarm: () => void;
  deletion?: DocumentDeletion | undefined;
};

const ROW_HEIGHT = 32;

const NO_TASK_FILES: readonly TaskFile[] = [];

function rowKey(file: FileOption): string {
  return file.path;
}

function rowHeight(): number {
  return ROW_HEIGHT;
}

function taskFilesOf(
  {
    worktreePath,
    documents,
  }: Pick<FilesViewProps, "worktreePath" | "documents">,
  readAt: Date,
): readonly TaskFile[] {
  if (worktreePath === null || documents === null) return NO_TASK_FILES;
  return documents.flatMap((document) =>
    document.initialPrompt
      ? []
      : [
          {
            path: document.path,
            name: document.name,
            age: formatAge(new Date(document.modifiedAt), readAt),
          },
        ],
  );
}

function TaskDocuments({
  files,
  openTabs,
  editorName,
  scrollParent,
  onOpen,
  onOpened,
  onWarm,
  deletion,
}: RowsProps) {
  if (files.length === 0) {
    return <NoDocumentsYet />;
  }
  return (
    <VirtualList
      rows={files}
      rowKey={rowKey}
      rowHeight={rowHeight}
      keepMounted={[]}
      keepVisible={null}
      scrollParent={scrollParent}
      role="list"
      aria-label="Artifacts"
      renderRow={(file) => {
        const row = (
          <FileRow
            file={file}
            open={openTabs.includes(file.path)}
            editorName={editorName}
            onOpen={onOpen}
            onOpened={onOpened}
            onWarm={onWarm}
          />
        );
        const item = (
          <div role="listitem" className="h-full">
            {row}
          </div>
        );
        return deletion?.deletable(file.path) === true ? (
          <FileRowMenu
            onDelete={() => {
              deletion.ask(file.path, null);
            }}
          >
            {item}
          </FileRowMenu>
        ) : (
          item
        );
      }}
    />
  );
}

function Footer({ taskId, ready }: { taskId: string; ready: boolean }) {
  const size = useWorktreeSize(taskId, ready);
  if (size === null || size.count === 0) return null;
  const files = `${formatCount(size.count)} ${size.count === 1 ? "file" : "files"}`;
  return (
    <p className="px-2 pt-3 text-note-muted">
      {`Type to search the ${size.truncated ? "first " : ""}${files} of the worktree by name.`}
    </p>
  );
}

export function FilesView({
  taskId,
  worktreePath,
  documents,
  failed,
  openTabs,
  readAt,
  onWarm,
  onOpened,
  header,
  below,
  deletion,
  keepsQuery = false,
}: FilesViewProps) {
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  const listId = useId();
  useFollowWorktreeFiles(taskId, worktreePath !== null);
  const listAgain = useListWorktreeFilesAgain(taskId);
  const editorName = editorLabel(useOpenInEditor(taskId).name);
  const openFile = useOpenFile(taskId);
  const opened = (): void => {
    onOpened?.();
  };
  const open = (file: FileOption): void => {
    openFile({ path: file.path, target: file.target });
    opened();
  };
  const taskFiles = taskFilesOf({ worktreePath, documents }, readAt);
  const search = useFileSearch({
    listId,
    documents: taskFiles,
    taskId,
    ready: worktreePath !== null,
    onOpen: open,
    onWarm,
    keepsQuery,
  });
  const rows = {
    openTabs,
    editorName,
    onOpen: open,
    onOpened: opened,
    onWarm,
  };
  const active =
    search.searching && search.artifacts.length + search.worktree.length > 0
      ? optionId(listId, search.selected)
      : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {header}
      <SearchField
        listId={listId}
        expanded={search.searching}
        activeId={active}
        query={search.query}
        found={search.searching ? search.artifacts.length + search.total : null}
        onChange={search.change}
        onKeyDown={search.onKeyDown}
        onFocus={listAgain}
      />
      <div
        id={listId}
        ref={setScroll}
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
      >
        {search.searching ? (
          <FileGroups listId={listId} search={search} {...rows} />
        ) : (
          <>
            <GroupTitle
              title="Artifacts"
              count={documents === null ? null : taskFiles.length}
            />
            {failed ? (
              <p className="px-2 py-3 text-row-muted">
                {MESSAGES["FILES.NOT_LOADED"].text}
              </p>
            ) : documents === null ? (
              <LoadingIndicator />
            ) : (
              <TaskDocuments
                files={search.artifacts}
                scrollParent={scroll}
                deletion={deletion}
                {...rows}
              />
            )}
            {below}
            <Footer taskId={taskId} ready={worktreePath !== null} />
          </>
        )}
      </div>
    </div>
  );
}
