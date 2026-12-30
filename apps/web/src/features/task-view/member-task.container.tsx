import { useParams, useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { useAnyAgentLaunchBlock } from "~/api/agent.queries";
import { useUnreadCommentsByPath } from "~/api/comment.queries";
import { useTaskCost } from "~/api/cost.queries";
import { useTaskRuns } from "~/api/flow.queries";
import { type MemberTask, useMemberTask } from "~/api/member-task.queries";
import { useOtherSpaceHolding } from "~/api/other-space.queries";
import { useTaskList } from "~/api/task.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { NotFound } from "~/components/app-shell/not-found";
import { OtherSpacePage } from "~/components/app-shell/other-space-page";
import { Page, PageHeader } from "~/components/app-shell/page";
import { TitleDetails } from "~/components/app-shell/title-details";
import { LoadingIndicator } from "~/components/loading-indicator";
import { SharingPaused } from "~/components/sharing-paused";
import { MemberActivity } from "~/features/task-view/components/member-activity";
import { MemberDocumentList } from "~/features/task-view/components/member-document-list";
import { MemberOwner } from "~/features/task-view/components/member-owner";
import { MemberTaskArchived } from "~/features/task-view/components/member-task-archived";
import { MemberTaskBreadcrumb } from "~/features/task-view/components/member-task-breadcrumb";
import { SessionList } from "~/features/task-view/components/session-list";
import { TaskMeta } from "~/features/task-view/components/task-meta";
import { TaskViewColumns } from "~/features/task-view/components/task-view-columns";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useNow } from "~/hooks/use-now";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { memberTaskQuery } from "~/lib/host-queries";
import { firstNameOf } from "~/lib/member-document";
import { MESSAGES } from "~/lib/messages";
import { memberTaskNoteOf, pickedUpEndingOf } from "~/lib/picked-up-task";
import { documentViewOf } from "~/lib/task-view-search";

const ROUTE = "/_app/board/tasks/$taskId";

export function MemberTaskContainer() {
  const taskId = useParams({ from: ROUTE, select: (params) => params.taskId });
  const space = useShownSpace();
  const pause = useSharingPause();
  const organisation = space.current !== null;
  const memberTask = useMemberTask(taskId, {
    follow: organisation && pause === null,
  });
  const elsewhere = useOtherSpaceHolding({
    wanted: !organisation || memberTask.data === null,
    query: (other) => memberTaskQuery(taskId, other),
    holds: (view) => view !== null,
    personal: false,
  });

  if (space.isPending) {
    return null;
  }
  if (elsewhere.space !== undefined) {
    return <OtherSpacePage what="task" space={elsewhere.space} />;
  }
  if (elsewhere.isPending) {
    return <LoadingIndicator />;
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
  const layout = useSearch({
    from: ROUTE,
    select: (search) => documentViewOf(search),
  });
  const now = useNow();
  const agentLaunchBlock = useAnyAgentLaunchBlock();
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  const archived = view.task.archivedAt !== null;
  const { taskId } = view.task;
  const task =
    useTaskList().data?.tasks.find(({ id }) => id === taskId) ?? null;
  const runs = useTaskRuns([taskId]);
  const cost = useTaskCost(taskId);
  const unreadComments = useUnreadCommentsByPath(taskId);
  return (
    <div ref={setScroll} className="min-h-0 flex-1 overflow-y-auto">
      <Page width="wide">
        <MemberOwner name={view.member.name} archived={archived} />
        <PageHeader title={view.task.title} scale="view" />
        <TaskMeta
          repoName={task?.repoName ?? view.task.repoName}
          branch={view.task.branch}
        />
        <TitleDetails taskId={taskId} />
        <MemberActivity activity={view.activity} />
        <TaskViewColumns
          main={
            <MemberDocumentList
              layoutFrom="/board/tasks/$taskId"
              memberTask={view}
              failed={false}
              view={layout}
              scrollParent={scroll}
              taskTitle={view.task.title}
              readAt={now}
              unreadComments={unreadComments}
            />
          }
          aside={
            archived && task === null ? (
              <MemberTaskArchived firstName={firstName} />
            ) : (
              <SessionList
                taskId={taskId}
                sessions={task?.sessions ?? []}
                taskOff={task?.state === "off"}
                newSessionDisabledReason={agentLaunchBlock}
                ended={task === null ? null : pickedUpEndingOf(task)}
                runs={runs}
                shown={runs.at(-1) ?? null}
                now={now}
                standalone
                note={memberTaskNoteOf(view.member.name)}
                cost={cost}
              />
            )
          }
        />
      </Page>
    </div>
  );
}
