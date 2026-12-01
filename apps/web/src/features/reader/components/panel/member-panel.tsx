import type { MemberDocument } from "@repo/sdk";

import { useMemberTask } from "~/api/member-task.queries";
import { useSyncMode } from "~/api/sync.queries";
import { PanelPortal } from "~/components/app-shell/panel-slot";
import { SharingPaused } from "~/components/sharing-paused";
import { useRereadMemberDocuments } from "~/features/reader/api/file.queries";
import {
  TabStack,
  warmTabReader,
} from "~/features/reader/components/panel/tab-stack";
import { FullPageButton } from "~/features/reader/components/tabs/full-page-button";
import { MemberFilesPopover } from "~/features/reader/components/tabs/member-files-popover";
import { TabBar } from "~/features/reader/components/tabs/tab-bar";
import { usePanelActions } from "~/features/reader/hooks/use-panel-actions";
import {
  type PanelState,
  usePanelState,
} from "~/features/reader/hooks/use-panel-state";
import { useTabPanel } from "~/features/reader/hooks/use-tab-panel";
import { editorLabel } from "~/features/reader/lib/opens-where";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { copyBranch } from "~/lib/copy-branch";
import { firstNameOf } from "~/lib/member-document";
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
  const tabs = state.tabs.filter((path) => known.has(path));
  if (tabs.length === state.tabs.length) {
    return state;
  }
  const doc =
    state.doc !== null && known.has(state.doc)
      ? state.doc
      : (tabs.at(-1) ?? null);
  return { ...state, tabs, doc };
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
  const actions = usePanelActions();
  const { taskId } = state;
  const organisation = useSyncMode().data?.mode === "organisation";
  const pause = useSharingPause();
  const memberTask = useMemberTask(taskId, {
    follow: organisation && pause === null,
  });
  const view = memberTask.data ?? null;
  const shown = view === null ? state : tabsWithin(state, view.documents);
  const focusOnShow = useTabPanel(shown, actions);
  useRereadMemberDocuments({ taskId, documents: view?.documents ?? null });

  if (shown.tabs.length === 0) {
    return null;
  }
  if (view === null) {
    return memberTask.isError ? (
      <p className="px-4 py-3 text-row-muted">
        {MESSAGES["DOCUMENTS.NOT_LOADED"].text}
      </p>
    ) : null;
  }
  const { doc, full } = shown;
  return (
    <>
      <PanelPortal>
        <div className="app-no-drag flex min-w-0 flex-1 items-center">
          <TabBar
            tabs={shown.tabs}
            doc={doc}
            onClose={actions.close}
            onMove={actions.move}
            onOpenFullPage={actions.showFullPage}
          />
          <MemberFilesPopover
            taskId={taskId}
            branch={view.task.branch}
            documents={view.documents}
            openTabs={shown.tabs}
            onCopyBranch={copyBranchOf}
            onWarm={warmTabReader}
          />
        </div>
        <FullPageButton full={full} onToggle={actions.toggleFullPage} />
      </PanelPortal>
      {pause === null ? (
        <TabStack
          state={shown}
          source={{ kind: "member", owner: { name: view.member.name } }}
          listings={null}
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
