import type { Task } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";

import { useAnyAgentLaunchBlock } from "~/api/agent.queries";
import { useTaskRuns } from "~/api/flow.queries";
import type { MemberTask } from "~/api/member-task.queries";
import { useRepos } from "~/api/repo.queries";
import { useCreateSession } from "~/api/session.mutations";
import { useTaskList } from "~/api/task.queries";
import { useStartMemberSession } from "~/api/team.mutations";
import { NotFound } from "~/components/app-shell/not-found";
import { LoadingIndicator } from "~/components/loading-indicator";
import { NewTaskUnavailable } from "~/features/new-task/components/new-task-unavailable";
import { SessionComposer } from "~/features/new-task/components/session-composer";
import {
  MemberSessionNote,
  TaskSessionNote,
} from "~/features/new-task/components/session-note";
import { useMemberRepository } from "~/features/new-task/hooks/use-member-repository";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { memberTaskQuery } from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import { startsStandalone } from "~/lib/new-session-label";

export function NewSessionContainer() {
  const agentLaunchBlock = useAnyAgentLaunchBlock();
  return agentLaunchBlock === null ? (
    <NewSessionForm />
  ) : (
    <NewTaskUnavailable reason={agentLaunchBlock} />
  );
}

function NewSessionForm() {
  const taskId = useParams({
    from: "/_app/tasks/$taskId/new-session",
    select: (params) => params.taskId,
  });
  const taskList = useTaskList();
  const shown = useShownSpace();
  const task =
    taskList.data?.tasks.find((candidate) => candidate.id === taskId) ?? null;
  const memberTask = useQuery({
    ...memberTaskQuery(taskId, shown.current),
    enabled: taskList.data !== undefined && task === null,
  });

  if (taskList.data === undefined) {
    return taskList.isError ? (
      <main className="flex flex-1 items-center justify-center p-6">
        <p className="text-body-muted">{MESSAGES["TASKS.NOT_LOADED"].text}</p>
      </main>
    ) : (
      <LoadingIndicator />
    );
  }
  if (task !== null) {
    return <TaskSession key={taskId} task={task} />;
  }
  if (memberTask.isPending) {
    return <LoadingIndicator />;
  }
  if (memberTask.isError) {
    return (
      <p className="px-8 pt-7 text-body-muted">
        {MESSAGES["PAGE.NOT_LOADED"].text}
      </p>
    );
  }
  return memberTask.data === null ? (
    <NotFound />
  ) : (
    <MemberTaskSession key={taskId} view={memberTask.data} />
  );
}

function TaskSession({ task }: { task: Task }) {
  const standalone = startsStandalone(task, useTaskRuns([task.id]));
  const repos = useRepos();
  const repo =
    repos.data?.repos.find(({ name }) => name === task.repoName) ?? null;
  const createSession = useCreateSession();
  return (
    <SessionComposer
      taskId={task.id}
      space={task.orgId}
      title={task.title}
      standalone={standalone}
      repo={repo}
      flowTaskId={task.id}
      newWorktree={false}
      needs={task.pickedUp === null ? "sessions" : "locks-folder"}
      note={<TaskSessionNote task={task} standalone={standalone} />}
      send={(session) => createSession.mutateAsync(session)}
    />
  );
}

function MemberTaskSession({ view: { task, member } }: { view: MemberTask }) {
  const { repo, unknown, newWorktree, ask, menu } = useMemberRepository(
    task.taskId,
  );
  const { current: space } = useShownSpace();
  const startSession = useStartMemberSession();
  return (
    <SessionComposer
      taskId={task.taskId}
      space={space}
      title={task.title}
      standalone
      repo={repo}
      flowTaskId={null}
      newWorktree={newWorktree}
      needs="locks-folder"
      repositoryMenu={menu}
      onRepositoryMissing={unknown ? ask : null}
      note={
        <MemberSessionNote
          memberName={member.name}
          missingRepo={unknown ? task.repoName : null}
        />
      }
      send={(session) =>
        startSession.mutateAsync({
          taskId: task.taskId,
          repoId: repo?.id ?? null,
          title: task.title,
          memberName: member.name,
          repoName: repo?.name ?? task.repoName,
          session,
        })
      }
    />
  );
}
