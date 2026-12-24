import { useUnreadCommentsByPath } from "~/api/comment.queries";
import { useMemberTask } from "~/api/member-task.queries";
import { useAnyConnection } from "~/api/server.queries";
import { MemberActivity } from "~/features/task-view/components/member-activity";
import { MemberDocumentList } from "~/features/task-view/components/member-document-list";
import { useNow } from "~/hooks/use-now";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import type { DocumentView } from "~/lib/document-view";

function useFollowedMemberTask(taskId: string) {
  const organisation = useAnyConnection() === true;
  const pause = useSharingPause();
  return useMemberTask(taskId, { follow: organisation && pause === null });
}

export function PickedUpActivity({ taskId }: { taskId: string }) {
  const memberTask = useFollowedMemberTask(taskId);
  return <MemberActivity activity={memberTask.data?.activity ?? null} />;
}

export function PickedUpDocuments({
  taskId,
  view,
  scrollParent,
  taskTitle,
}: {
  taskId: string;
  view: DocumentView;
  scrollParent: HTMLElement | null;
  taskTitle: string;
}) {
  const memberTask = useFollowedMemberTask(taskId);
  const now = useNow();
  const unreadComments = useUnreadCommentsByPath(taskId);
  return (
    <MemberDocumentList
      layoutFrom="/tasks/$taskId/"
      memberTask={memberTask.data ?? null}
      failed={memberTask.isError || memberTask.data === null}
      view={view}
      scrollParent={scrollParent}
      taskTitle={taskTitle}
      readAt={now}
      unreadComments={unreadComments}
    />
  );
}
