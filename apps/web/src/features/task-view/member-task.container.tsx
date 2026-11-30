import { useParams, useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { useAgentLaunchBlock } from "~/api/claude-code.queries";
import { type MemberTask, useMemberTask } from "~/api/member-task.queries";
import { useSyncMode } from "~/api/sync.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { NotFound } from "~/components/app-shell/not-found";
import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { SharingPaused } from "~/components/sharing-paused";
import { DocumentList } from "~/features/task-view/components/document-list";
import { MemberOwner } from "~/features/task-view/components/member-owner";
import { MemberTaskArchived } from "~/features/task-view/components/member-task-archived";
import { MemberTaskBreadcrumb } from "~/features/task-view/components/member-task-breadcrumb";
import { PickUpTask } from "~/features/task-view/components/pick-up-task";
import { TaskMeta } from "~/features/task-view/components/task-meta";
import { TaskViewColumns } from "~/features/task-view/components/task-view-columns";
import { useNow } from "~/hooks/use-now";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import {
  firstNameOf,
  openCommentsOf,
  toDocuments,
} from "~/lib/member-document";
import { MESSAGES } from "~/lib/messages";

const ROUTE = "/_app/board/tasks/$taskId";

export function MemberTaskContainer() {
  const taskId = useParams({ from: ROUTE, select: (params) => params.taskId });
  const syncMode = useSyncMode();
  const pause = useSharingPause();
  const organisation = syncMode.data?.mode === "organisation";
  const memberTask = useMemberTask(taskId, {
    follow: organisation && pause === null,
  });

  if (syncMode.data === undefined) {
    return null;
  }
  if (!organisation) {
    return <NotFound />;
  }
  if (memberTask.data === undefined) {
    return memberTask.isError ? (
      <p className="px-8 pt-7 text-body-muted">
        {MESSAGES["PAGE.NOT_LOADED"].text}
      </p>
    ) : (
      <LoadingIndicator />
    );
  }
  if (memberTask.data === null) {
    return <NotFound />;
  }
  const view = memberTask.data;
  const firstName = firstNameOf(view.member.name);

  return (
    <main
      aria-label={`${view.member.name}'s task`}
      className="flex min-h-0 flex-1 flex-col"
    >
      <HeaderPortal slot="title">
        <MemberTaskBreadcrumb
          memberName={view.member.name}
          title={view.task.title}
        />
      </HeaderPortal>
      {pause === null ? (
        <MemberTaskPage view={view} firstName={firstName} />
      ) : (
        <SharingPaused
          title={`${firstName}'s task is paused`}
          pause={pause}
          place="page"
          about="member"
        />
      )}
    </main>
  );
}

function MemberTaskPage({
  view,
  firstName,
}: {
  view: MemberTask;
  firstName: string;
}) {
  const layout = useSearch({ from: ROUTE, select: (search) => search.view });
  const now = useNow();
  const agentLaunchBlock = useAgentLaunchBlock();
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  const archived = view.task.archivedAt !== null;
  return (
    <div ref={setScroll} className="min-h-0 flex-1 overflow-y-auto">
      <Page width="wide">
        <MemberOwner name={view.member.name} archived={archived} />
        <PageHeader title={view.task.title} scale="view" />
        <TaskMeta repoName={view.task.repoName} branch={view.task.branch} />
        <TaskViewColumns
          main={
            <DocumentList
              layoutFrom="/board/tasks/$taskId"
              documents={toDocuments(view.documents)}
              failed={false}
              view={layout}
              scrollParent={scroll}
              taskTitle={view.task.title}
              readAt={now}
              openComments={openCommentsOf(view.documents)}
            />
          }
          aside={
            archived ? (
              <MemberTaskArchived firstName={firstName} />
            ) : (
              <PickUpTask
                taskId={view.task.taskId}
                title={view.task.title}
                repoName={view.task.repoName}
                repoRemote={view.task.repoRemote}
                memberName={view.member.name}
                firstName={firstName}
                disabledReason={agentLaunchBlock}
              />
            )
          }
        />
      </Page>
    </div>
  );
}
