import type { MemberDocument } from "@repo/sdk";
import { useId } from "react";

import { GroupTitle } from "~/components/group-title";
import { KeepDocuments } from "~/components/keep-documents";
import {
  FileGroups,
  NoDocumentsYet,
} from "~/features/reader/components/files/file-groups";
import { FileRow } from "~/features/reader/components/files/file-row";
import { SearchField } from "~/features/reader/components/files/search-field";
import { FilesPopover } from "~/features/reader/components/tabs/files-popover";
import {
  isOpen,
  optionId,
  taskFilesOf,
  useFileSearch,
} from "~/features/reader/hooks/use-file-search";
import { useOpenFile } from "~/features/reader/hooks/use-open-file";
import { editorLabel } from "~/features/reader/lib/opens-where";
import { useKeepDocuments } from "~/hooks/use-keep-documents";
import { useNow } from "~/hooks/use-now";
import { staysOf } from "~/lib/document-stay";
import { memberDocumentsOf } from "~/lib/member-document";

type MemberFilesPopoverProps = {
  taskId: string;
  branch: string | null;
  documents: readonly MemberDocument[];
  archived: boolean;
  openTabs: readonly string[];
  onCopyBranch: (branch: string) => void;
  onWarm: () => void;
};

type MemberFilesProps = Omit<
  MemberFilesPopoverProps,
  "branch" | "onCopyBranch"
> & {
  onOpened?: () => void;
};

const EDITOR_NAME = editorLabel(undefined);

export function MemberFiles({
  taskId,
  documents,
  archived,
  openTabs,
  onWarm,
  onOpened = () => undefined,
}: MemberFilesProps) {
  const listId = useId();
  const now = useNow();
  const keeping = useKeepDocuments({ taskId, documents, archived });
  const openFile = useOpenFile(taskId);
  const shown = memberDocumentsOf(documents);
  const files = taskFilesOf(shown, {
    readAt: now,
    stays: staysOf(shown, { documents, now }),
  });
  const search = useFileSearch({
    listId,
    documents: files,
    taskId,
    ready: false,
    onOpen: (file) => {
      openFile({ path: file.path, target: "tab" });
      onOpened();
    },
    onWarm,
  });
  const rows = {
    editorName: EDITOR_NAME,
    onOpen: () => undefined,
    onOpened,
    onWarm,
  };
  const active =
    search.searching && search.artifacts.length > 0
      ? optionId(listId, search.selected)
      : null;
  return (
    <>
      <SearchField
        listId={listId}
        expanded={search.searching}
        activeId={active}
        query={search.query}
        found={search.searching ? search.artifacts.length : null}
        onChange={search.change}
        onKeyDown={search.onKeyDown}
        onFocus={() => undefined}
      />
      <div id={listId} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {search.searching ? (
          <FileGroups listId={listId} search={search} {...rows} />
        ) : (
          <>
            <GroupTitle title="Artifacts" count={files.length} />
            {files.length === 0 ? (
              <NoDocumentsYet />
            ) : (
              <div role="list" aria-label="Artifacts">
                {search.artifacts.map((file) => (
                  <div key={file.path} role="listitem">
                    <FileRow
                      file={file}
                      open={isOpen(file, openTabs)}
                      {...rows}
                    />
                  </div>
                ))}
              </div>
            )}
            <div className="px-2 pt-2">
              <KeepDocuments keeping={keeping} />
            </div>
          </>
        )}
      </div>
    </>
  );
}

export function MemberFilesPopover({
  branch,
  onCopyBranch,
  ...files
}: MemberFilesPopoverProps) {
  return (
    <FilesPopover branch={branch} onCopyBranch={onCopyBranch}>
      {(close) => <MemberFiles {...files} onOpened={close} />}
    </FilesPopover>
  );
}
