import type { Document, FileRead } from "@repo/sdk";
import { isVariantDir } from "@repo/sdk/variant-path";

import { useUnreadCommentsByPath } from "~/api/comment.queries";
import {
  useCachedDocumentFiles,
  useDocumentList,
  useDocumentListReadAt,
} from "~/api/document.queries";
import { useTaskList } from "~/api/task.queries";
import { useVersionedDocuments } from "~/api/versioned-document.queries";
import { PanelPortal } from "~/components/app-shell/panel-slot";
import {
  usePrefetchTabs,
  useRereadChangedDocuments,
} from "~/features/reader/api/file.queries";
import { BranchLine } from "~/features/reader/components/files/branch-line";
import { DeleteDocumentDialog } from "~/features/reader/components/files/delete-document-dialog";
import { FilesList } from "~/features/reader/components/files/files-list";
import { FilesView } from "~/features/reader/components/files/files-view";
import {
  TabStack,
  warmTabReader,
} from "~/features/reader/components/panel/tab-stack";
import { useToolsSlot } from "~/features/reader/components/panel/tools-slot";
import { AddFilePopover } from "~/features/reader/components/tabs/add-file-popover";
import { FullPageButton } from "~/features/reader/components/tabs/full-page-button";
import { TabBar } from "~/features/reader/components/tabs/tab-bar";
import { useCloseChosenVariants } from "~/features/reader/hooks/use-close-chosen-variants";
import { useDocumentDeletion } from "~/features/reader/hooks/use-document-deletion";
import { usePanelActions } from "~/features/reader/hooks/use-panel-actions";
import {
  type PanelState,
  usePanelState,
} from "~/features/reader/hooks/use-panel-state";
import { useParseAhead } from "~/features/reader/hooks/use-parsed-document";
import { useReaderLinks } from "~/features/reader/hooks/use-reader-links";
import { useTabPanel } from "~/features/reader/hooks/use-tab-panel";
import { kindsOfFiles } from "~/features/reader/lib/file-path";
import type { ReaderSource } from "~/features/reader/lib/reader-document";
import { copyBranch } from "~/lib/copy-branch";
import type { VersionedDocument } from "~/lib/document-versions";
import { isPickedUp } from "~/lib/picked-up-task";
import { recalledTab } from "~/lib/task-panels";

const NO_PATHS: readonly string[] = [];

const NO_DOCUMENTS: readonly Document[] = [];

const NO_VERSIONED: readonly VersionedDocument[] = [];

const TASK_SOURCE: ReaderSource = { kind: "task" };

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
  const versioned = useVersionedDocuments(state.taskId);
  const readAt = useDocumentListReadAt(taskId, listed);
  const contents = usePrefetchTabs({
    taskId,
    paths:
      worktreePath === null
        ? NO_PATHS
        : state.tabs.filter((path) => !isVariantDir(path)),
  });
  useParseAhead(hiddenRenderedTabs(state, contents));
  useRereadChangedDocuments({
    taskId,
    documents: useCachedDocumentFiles(state.taskId),
  });
  return {
    task,
    worktreePath,
    listed: listed ?? NO_DOCUMENTS,
    documents:
      task === null || worktree?.status === "failed" ? NO_VERSIONED : versioned,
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
  const deleting = useDocumentDeletion({
    taskId: state.taskId ?? "",
    documents: files.documents,
    enabled: files.task !== null && !isPickedUp(files.task),
    onDeleted: actions.leaveVersion,
  });
  const { taskId, doc, full } = state;
  const focusOnShow = useTabPanel(state, actions);
  useCloseChosenVariants(state, actions);
  const unreadComments = useUnreadCommentsByPath(taskId ?? "");
  const links = useReaderLinks({
    taskId: taskId ?? "",
    documents: files.listed,
  });

  const tools = useToolsSlot();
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
                kinds={kindsOfFiles(files.documents ?? NO_VERSIONED)}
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
          documents={files.documents ?? NO_VERSIONED}
          deletion={deleting.deletion}
          focusOnShow={focusOnShow}
          links={links}
          actions={actions}
        />
      ) : (
        <FilesList>
          <FilesView
            key={taskId}
            {...shownFiles}
            deletion={deleting.deletion}
            below={tools}
            keepsQuery
          />
        </FilesList>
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
