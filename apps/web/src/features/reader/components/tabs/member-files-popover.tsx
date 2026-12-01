import type { MemberDocument } from "@repo/sdk";
import { Plus } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { BranchLine } from "~/features/reader/components/files/branch-line";
import {
  FileGroups,
  GroupTitle,
  NoDocumentsYet,
} from "~/features/reader/components/files/file-groups";
import { FileRow } from "~/features/reader/components/files/file-row";
import { SearchField } from "~/features/reader/components/files/search-field";
import { focusSearch } from "~/features/reader/components/tabs/add-file-popover";
import {
  optionId,
  type TaskFile,
  useFileSearch,
} from "~/features/reader/hooks/use-file-search";
import { useOpenFile } from "~/features/reader/hooks/use-open-file";
import { editorLabel } from "~/features/reader/lib/opens-where";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { toDocuments } from "~/lib/member-document";

type MemberFilesPopoverProps = {
  taskId: string;
  branch: string | null;
  documents: readonly MemberDocument[];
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

function filesOf(
  documents: readonly MemberDocument[],
  now: Date,
): readonly TaskFile[] {
  return toDocuments(documents).flatMap((document) =>
    document.initialPrompt
      ? []
      : [
          {
            path: document.path,
            name: document.name,
            age: formatAge(new Date(document.modifiedAt), now),
          },
        ],
  );
}

export function MemberFiles({
  taskId,
  documents,
  openTabs,
  onWarm,
  onOpened = () => undefined,
}: MemberFilesProps) {
  const listId = useId();
  const now = useNow();
  const openFile = useOpenFile(taskId);
  const files = filesOf(documents, now);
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
                      open={openTabs.includes(file.path)}
                      {...rows}
                    />
                  </div>
                ))}
              </div>
            )}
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
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label="Open a file"
              className="app-no-drag ml-0.5 shrink-0"
            >
              <Plus aria-hidden="true" className="size-3.5" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Open a file</TooltipContent>
      </Tooltip>
      <PopoverContent
        size="files"
        align="start"
        sideOffset={8}
        aria-label="Files of the task"
        onOpenAutoFocus={focusSearch}
      >
        {branch === null ? null : (
          <div className="flex h-9 shrink-0 items-center border-b px-3">
            <BranchLine branch={branch} onCopy={onCopyBranch} />
          </div>
        )}
        <MemberFiles
          {...files}
          onOpened={() => {
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
