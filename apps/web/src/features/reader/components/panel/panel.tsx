import type { Document, FileRead } from "@repo/sdk";

import { useUnreadCommentsByPath } from "~/api/comment.queries";
import { useDocumentList, useDocumentListReadAt } from "~/api/document.queries";
import { useTaskList } from "~/api/task.queries";
import { PanelPortal } from "~/components/app-shell/panel-slot";
import {
  usePrefetchTabs,
  useRereadChangedDocuments,
} from "~/features/reader/api/file.queries";
import { BranchLine } from "~/features/reader/components/files/branch-line";
import { DeleteDocumentDialog } from "~/features/reader/components/files/delete-document-dialog";
import { FilesView } from "~/features/reader/components/files/files-view";
import type { DocumentListing } from "~/features/reader/components/header/reader-header";
import {
  TabStack,
  warmTabReader,
} from "~/features/reader/components/panel/tab-stack";
import { AddFilePopover } from "~/features/reader/components/tabs/add-file-popover";
import { FullPageButton } from "~/features/reader/components/tabs/full-page-button";
import { TabBar } from "~/features/reader/components/tabs/tab-bar";
import { useDocumentDeletion } from "~/features/reader/hooks/use-document-deletion";
import { useOutsideDocuments } from "~/features/reader/hooks/use-outside-documents";
import { usePanelActions } from "~/features/reader/hooks/use-panel-actions";
import {
  type PanelState,
  usePanelState,
} from "~/features/reader/hooks/use-panel-state";
import { useParseAhead } from "~/features/reader/hooks/use-parsed-document";
import { useReaderLinks } from "~/features/reader/hooks/use-reader-links";
import { useTabPanel } from "~/features/reader/hooks/use-tab-panel";
import { isAdded } from "~/features/reader/lib/outside-documents";
import type { ReaderSource } from "~/features/reader/lib/reader-document";
import { copyBranch } from "~/lib/copy-branch";
import { isPickedUp } from "~/lib/picked-up-task";
import { recalledTab } from "~/lib/task-panels";

const NO_PATHS: readonly string[] = [];

const NO_DOCUMENTS: readonly Document[] = [];

const TASK_SOURCE: ReaderSource = { kind: "task" };

function listingsOf(
  documents: readonly Document[] | null,
): ReadonlyMap<string, DocumentListing> | null {
  if (documents === null) return null;
  return new Map(
    documents.map((document) => [
      document.path,
      isAdded(document) ? "added" : "task-folder",
    ]),
  );
}

function hiddenRenderedTabs(
  state: PanelState,
  contents: readonly (FileRead | undefined)[],
) {
  return state.tabs.flatMap((path, index) => {
    const read = contents[index];
    if (
      path === state.doc ||
      read?.kind !== "markdown" ||
      read.content === null ||
      read.fingerprint === null ||
      (state.taskId !== null &&
        recalledTab({ taskId: state.taskId, path }).dv === "source")
    ) {
      return [];
    }
    return [{ path, text: read.content, fingerprint: read.fingerprint }];
  });
}

function useTaskFiles(state: PanelState) {
  const taskId = state.taskId ?? "";
  const taskList = useTaskList();
  const task =
    taskList.data?.tasks.find((candidate) => candidate.id === state.taskId) ??
    null;
  const worktree = task?.worktree ?? null;
  const worktreePath =
    worktree?.status === "ready" ? (worktree.path ?? null) : null;
  const documentList = useDocumentList(taskId, worktreePath !== null);
  const listed = documentList.data ?? null;
  const readAt = useDocumentListReadAt(taskId, listed);
  const contents = usePrefetchTabs({
    taskId,
    paths: worktreePath === null ? NO_PATHS : state.tabs,
  });
  useParseAhead(hiddenRenderedTabs(state, contents));
  useRereadChangedDocuments({
    taskId,
    documents: listed,
  });
  return {
    task,
    worktreePath,
    documents: task === null ? [] : listed,
    failed: task !== null && documentList.isError,
    readAt,
  };
}

function copyBranchOf(branch: string): void {
  void copyBranch(branch);
}

export function Panel() {
  const state = usePanelState();
  const files = useTaskFiles(state);
  const actions = usePanelActions();
  const outside = useOutsideDocuments({
    taskId: state.taskId ?? "",
    worktreePath: files.worktreePath,
    documents: files.documents,
  });
  const deleting = useDocumentDeletion({
    taskId: state.taskId ?? "",
    documents: files.documents,
    enabled: files.task !== null && !isPickedUp(files.task),
    onDeleted: actions.close,
  });
  const { taskId, doc, full } = state;
  const focusOnShow = useTabPanel(state, actions);
  const unreadComments = useUnreadCommentsByPath(taskId ?? "");
  const links = useReaderLinks({
    taskId: taskId ?? "",
    documents: files.documents ?? NO_DOCUMENTS,
  });

  const { task } = files;
  if (taskId === null || task === null) return null;
  const reading = state.tabs.length > 0;
  const shownFiles = {
    taskId,
    worktreePath: files.worktreePath,
    documents: files.documents,
    failed: files.failed,
    openTabs: state.tabs,
    readAt: files.readAt,
    onWarm: warmTabReader,
    onDropFiles: outside.addDropped,
    offers: outside,
  };
  return (
    <>
      <PanelPortal>
        {reading ? (
          <>
            <div className="app-no-drag flex min-w-0 flex-1 items-center">
              <TabBar
                tabs={state.tabs}
                doc={doc}
                unreadComments={unreadComments}
                onClose={actions.close}
                onMove={actions.move}
                onOpenFullPage={actions.showFullPage}
              />
              <AddFilePopover
                {...shownFiles}
                branch={task.branch}
                onCopyBranch={copyBranchOf}
              />
            </div>
            <FullPageButton full={full} onToggle={actions.toggleFullPage} />
          </>
        ) : (
          task.branch !== null && (
            <BranchLine branch={task.branch} onCopy={copyBranchOf} />
          )
        )}
      </PanelPortal>
      {reading ? (
        <TabStack
          key={taskId}
          state={{ ...state, taskId }}
          source={TASK_SOURCE}
          listings={listingsOf(files.documents)}
          onAddDocument={outside.add}
          deletion={deleting.deletion}
          focusOnShow={focusOnShow}
          links={links}
          actions={actions}
        />
      ) : (
        <FilesView
          key={taskId}
          {...shownFiles}
          deletion={deleting.deletion}
          keepsQuery
        />
      )}
      {deleting.pending !== null && (
        <DeleteDocumentDialog
          pending={deleting.pending}
          onClose={deleting.close}
          onConfirm={deleting.confirm}
        />
      )}
    </>
  );
}
