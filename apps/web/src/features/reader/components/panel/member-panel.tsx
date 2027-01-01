import type { MemberDocument } from "@repo/sdk";

import { useUnreadCommentsByPath } from "~/api/comment.queries";
import { useMemberTask } from "~/api/member-task.queries";
import { useAnyConnection } from "~/api/server.queries";
import { useTaskList } from "~/api/task.queries";
import { PanelPortal } from "~/components/app-shell/panel-slot";
import { SharingPaused } from "~/components/sharing-paused";
import {
  useKeepMemberDocuments,
  useRereadMemberDocuments,
} from "~/features/reader/api/file.queries";
import { BranchLine } from "~/features/reader/components/files/branch-line";
import { FilesList } from "~/features/reader/components/files/files-list";
import {
  TabStack,
  warmTabReader,
} from "~/features/reader/components/panel/tab-stack";
import { FullPageButton } from "~/features/reader/components/tabs/full-page-button";
import {
  MemberFiles,
  MemberFilesPopover,
} from "~/features/reader/components/tabs/member-files-popover";
import { TabBar } from "~/features/reader/components/tabs/tab-bar";
import { usePanelActions } from "~/features/reader/hooks/use-panel-actions";
import {
  type PanelState,
  usePanelState,
} from "~/features/reader/hooks/use-panel-state";
import { useTabPanel } from "~/features/reader/hooks/use-tab-panel";
import { kindsOfFiles } from "~/features/reader/lib/file-path";
import { editorLabel } from "~/features/reader/lib/opens-where";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";
import { listedAmong } from "~/features/reader/lib/tab-moves";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { copyBranch } from "~/lib/copy-branch";
import { firstNameOf, memberDocumentsOf } from "~/lib/member-document";
import { MESSAGES } from "~/lib/messages";
import { openOutside } from "~/lib/open-outside";

const MEMBER_LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: openOutside,
  editorName: editorLabel(undefined),
};

function copyBranchOf(branch: string): void {
  void copyBranch(branch);
}

function tabsWithin<State extends PanelState>(
  state: State,
  documents: readonly MemberDocument[],
): State {
  const known = new Set(documents.map(({ path }) => path));
  const listed = listedAmong(state, (path) => known.has(path));
  return listed.tabs.length === state.tabs.length
    ? state
    : { ...state, ...listed };
}

function useShownBranch(memberBranch: string | null): string | null {
  const ownTaskId = useOwnTaskId();
  const pickedUp = useTaskList().data?.tasks.find(
    (candidate) => candidate.id === ownTaskId,
  );
  return ownTaskId === null ? memberBranch : (pickedUp?.branch ?? null);
}

export function MemberPanel() {
  const state = usePanelState();
  const { taskId } = state;
  return taskId === null ? null : (
    <MemberTaskPanel state={{ ...state, taskId }} />
  );
}

function MemberTaskPanel({
  state,
}: {
  state: PanelState & { taskId: string };
}) {
  const { taskId } = state;
  const organisation = useAnyConnection() === true;
  const pause = useSharingPause();
  const memberTask = useMemberTask(taskId, {
    follow: organisation && pause === null,
  });
  const view = memberTask.data ?? null;
  const shown = view === null ? state : tabsWithin(state, view.documents);
  const actions = usePanelActions((path) => shown.tabs.includes(path));
  const focusOnShow = useTabPanel(shown, actions);
  const unreadComments = useUnreadCommentsByPath(taskId);
  const branch = useShownBranch(view?.task.branch ?? null);
  useKeepMemberDocuments({ taskId, paths: shown.tabs });
  useRereadMemberDocuments({ taskId, documents: view?.documents ?? null });

  if (view === null) {
    return memberTask.isError ? (
      <p className="px-4 py-3 text-row-muted">
        {MESSAGES["DOCUMENTS.NOT_LOADED"].text}
      </p>
    ) : null;
  }
  const files = {
    taskId,
    documents: view.documents,
    archived: view.task.archivedAt !== null,
    openTabs: shown.tabs,
    onWarm: warmTabReader,
  };
  if (shown.tabs.length === 0) {
    return (
      <>
        <PanelPortal>
          {branch !== null && (
            <BranchLine branch={branch} onCopy={copyBranchOf} />
          )}
        </PanelPortal>
        <FilesList>
          <MemberFiles {...files} />
        </FilesList>
      </>
    );
  }
  const { doc, full } = shown;
  const documents = memberDocumentsOf(view.documents);
  return (
    <>
      <PanelPortal>
        <div className="app-no-drag flex min-w-0 flex-1 items-center">
          <TabBar
            tabs={shown.tabs}
            doc={doc}
            kinds={kindsOfFiles(documents)}
            unreadComments={unreadComments}
            onClose={actions.close}
            onMove={actions.move}
            onOpenFullPage={actions.showFullPage}
          />
          <MemberFilesPopover
            {...files}
            branch={branch}
            onCopyBranch={copyBranchOf}
          />
        </div>
        <FullPageButton full={full} onToggle={actions.toggleFullPage} />
      </PanelPortal>
      {pause === null ? (
        <TabStack
          key={shown.taskId}
          state={shown}
          source={{ kind: "member", owner: { name: view.member.name } }}
          documents={documents}
          focusOnShow={focusOnShow}
          links={MEMBER_LINKS}
          actions={actions}
        />
      ) : (
        <div className="px-4">
          <SharingPaused
            title={`${firstNameOf(view.member.name)}'s document is paused`}
            pause={pause}
            about="member"
          />
        </div>
      )}
    </>
  );
}
