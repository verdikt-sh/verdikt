import type {
  FindLaunchScriptInput,
  FlowChangesInput,
  RunAgainFrom,
  MemberDocumentPathInput,
  RefreshOutputInput,
  ScriptName,
  StepScriptInput,
  StepTestTarget,
  SuggestInput,
  TaskRuns,
  WorktreePresence,
} from "@repo/sdk";
import { TASK_RUNS_AT_MOST } from "@repo/sdk/task-title";
import {
  type Query,
  type QueryClient,
  queryOptions,
  skipToken,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import { loadQuery } from "~/lib/load-query";
import { isMissing } from "~/lib/missing-worktree";
import {
  AT_DEFAULT,
  type FlowReadOptions,
  type StartAsk,
} from "~/lib/start-ask";

const PRESENCE_OF = "worktreePresenceOf";

const NEWER_RELEASE_STALE_MS = 24 * 60 * 60 * 1000;
export const PRESENCE_REREAD_MS = 2000;
const LEFT_CONFLICT_REREAD_MS = 2000;
const WORKFLOW_PHASES_REREAD_MS = 3000;
const OUTPUT_REFRESH_MS = 60_000;

type PresenceRead = Query & {
  state: { data: WorktreePresence | undefined };
  meta: Record<typeof PRESENCE_OF, string>;
};

export function taskListQuery() {
  return orpc.task.list.queryOptions();
}

export function notificationPermissionQuery() {
  return orpc.notification.permission.queryOptions({
    refetchOnWindowFocus: "always",
  });
}

export function archivedQuery() {
  return orpc.task.archived.queryOptions({
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export async function invalidateArchived(
  queryClient: QueryClient,
): Promise<void> {
  queryClient.removeQueries({ queryKey: orpc.archive.key(), type: "inactive" });
  await queryClient.invalidateQueries({ queryKey: archivedQuery().queryKey });
}

export async function cancelRestoreReads(
  queryClient: QueryClient,
): Promise<void> {
  await Promise.all([
    queryClient.cancelQueries({ queryKey: archivedQuery().queryKey }),
    queryClient.cancelQueries({ queryKey: taskListQuery().queryKey }),
  ]);
}

export function repoListQuery() {
  return orpc.repo.list.queryOptions({ staleTime: Infinity });
}

export function branchListQuery(repoId: string | null) {
  return orpc.repo.branches.queryOptions({
    input: repoId === null ? skipToken : { repoId },
    staleTime: Infinity,
  });
}

export function syncStatusQuery() {
  return orpc.sync.status.queryOptions({
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

export function memberTaskQuery(taskId: string) {
  return orpc.team.task.queryOptions({ input: { taskId } });
}

export function memberDocumentPathQuery(input: MemberDocumentPathInput) {
  return orpc.team.documentPath.queryOptions({ input });
}

export function pickUpRepoQuery(taskId: string) {
  return orpc.team.pickUpRepo.queryOptions({ input: { taskId } });
}

export function serverQuery() {
  return orpc.server.get.queryOptions();
}

export function accessLinkQuery() {
  return orpc.server.getAccessLink.queryOptions({ staleTime: Infinity });
}

export function devicesQuery(orgId: string | null) {
  return queryOptions({
    queryKey: orpc.server.listDevices.queryKey({
      input: { orgId: orgId ?? "" },
    }),
    queryFn:
      orgId === null
        ? skipToken
        : ({ client }) =>
            orpc.server.listDevices.call({ orgId }).finally(() => {
              void invalidateServerState(client);
            }),
  });
}

export function membersQuery(orgId: string | null) {
  return queryOptions({
    queryKey: orpc.server.listMembers.queryKey({
      input: { orgId: orgId ?? "" },
    }),
    queryFn:
      orgId === null
        ? skipToken
        : ({ client }) =>
            orpc.server.listMembers.call({ orgId }).finally(() => {
              void invalidateServerState(client);
            }),
  });
}

export async function invalidateServerState(
  queryClient: QueryClient,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: serverQuery().queryKey });
}

export function hostInfoQuery() {
  return orpc.system.info.queryOptions();
}

export function newerReleaseQuery() {
  return orpc.release.newer.queryOptions({
    staleTime: NEWER_RELEASE_STALE_MS,
    retry: false,
  });
}

export function preferencesQuery() {
  return orpc.preference.get.queryOptions({ staleTime: Infinity });
}

export function taskPanelsQuery() {
  return orpc.taskPanel.list.queryOptions({ staleTime: Infinity });
}

export function openInQuery() {
  return queryOptions({
    queryKey: orpc.openIn.list.queryKey(),
    queryFn: () => orpc.openIn.list.call(),
  });
}

export function claudeCodeQuery() {
  return orpc.claudeCode.find.queryOptions({ staleTime: Infinity });
}

export function agentInstructionQuery() {
  return orpc.session.agentInstruction.queryOptions({ staleTime: Infinity });
}

export function sessionAdditionsQuery() {
  return orpc.session.additions.queryOptions({ staleTime: Infinity });
}

export function sessionScreenQuery(sessionId: string) {
  return orpc.session.lastScreen.queryOptions({
    input: { sessionId },
    refetchOnWindowFocus: false,
  });
}

export function claudeModelsQuery() {
  return queryOptions({
    queryKey: orpc.claudeCode.models.queryKey(),
    queryFn: async ({ client, queryKey }) => {
      const kept = await orpc.claudeCode.models.call({ fresh: false });
      void orpc.claudeCode.models.call({ fresh: true }).then(
        (fresh) => {
          client.setQueryData(queryKey, fresh);
        },
        () => null,
      );
      return kept;
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

export function loadSettings(queryClient: QueryClient) {
  void queryClient.query(openInQuery()).catch(() => null);
  return Promise.all([
    loadQuery(queryClient, { ...hostInfoQuery(), staleTime: "static" }),
    loadQuery(queryClient, { ...serverQuery(), staleTime: "static" }),
    loadQuery(queryClient, { ...preferencesQuery(), staleTime: "static" }),
  ]);
}

export function scriptRunQuery(taskId: string, script: ScriptName) {
  const input = { taskId, script };
  return queryOptions({
    queryKey: orpc.script.get.queryKey({ input }),
    queryFn: () => orpc.script.get.call(input),
    refetchOnWindowFocus: false,
  });
}

export function restoreRunQuery(taskId: string) {
  return orpc.task.restoreRun.queryOptions({
    input: { taskId },
    refetchOnWindowFocus: false,
  });
}

export function worktreePresenceQuery(taskId: string) {
  return orpc.task.worktreePresence.queryOptions({
    input: { taskId },
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: PRESENCE_REREAD_MS,
    meta: { [PRESENCE_OF]: taskId },
  });
}

export function leftConflictQuery(taskId: string) {
  return orpc.variant.leftConflict.queryOptions({
    input: { taskId },
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: ({ state }) =>
      (state.data ?? null) === null ? false : LEFT_CONFLICT_REREAD_MS,
  });
}

export function putBackQuery(taskId: string) {
  return orpc.checkpoint.putBack.queryOptions({ input: { taskId } });
}

export async function invalidatePresence(
  queryClient: QueryClient,
  taskId: string,
): Promise<void> {
  await queryClient.invalidateQueries({
    queryKey: worktreePresenceQuery(taskId).queryKey,
  });
}

export function isPresenceRead(query: Query): query is PresenceRead {
  return typeof query.meta?.[PRESENCE_OF] === "string";
}

export function missingWorktreeTaskIds(queryClient: QueryClient): string[] {
  return queryClient
    .getQueryCache()
    .getAll()
    .filter(isPresenceRead)
    .filter((query) => isMissing(query.state.data))
    .map((query) => query.meta[PRESENCE_OF]);
}

export function trustedReposQuery() {
  return orpc.script.trusted.queryOptions();
}

export function documentListQuery(taskId: string) {
  return orpc.document.list.queryOptions({ input: { taskId } });
}

export function uncommittedQuery(taskId: string) {
  return orpc.task.uncommitted.queryOptions({
    input: { taskId },
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function moveToPersonalFactsQuery(taskId: string | null) {
  return orpc.task.moveToPersonalFacts.queryOptions({
    input: taskId === null ? skipToken : { taskId },
    staleTime: 0,
  });
}

export function openCommentCountsQuery(taskId: string) {
  return orpc.comment.countOpen.queryOptions({ input: { taskId } });
}

export function commentThreadsQuery(taskId: string, path: string) {
  return orpc.comment.listThreads.queryOptions({ input: { taskId, path } });
}

export function unreadCommentsQuery() {
  return orpc.comment.listUnread.queryOptions();
}

export function commentAuthorQuery() {
  return orpc.comment.author.queryOptions({ staleTime: Infinity });
}

export function skillListQuery(
  repoId: string | null,
  start: StartAsk = AT_DEFAULT,
) {
  return orpc.skill.list.queryOptions({
    input: repoId === null ? skipToken : { repoId, ...start },
    staleTime: Infinity,
  });
}

export function flowListQuery(
  repoId: string | null,
  start: StartAsk = AT_DEFAULT,
) {
  const input = repoId === null ? skipToken : { repoId, ...start };
  return queryOptions({
    queryKey: orpc.flow.list.queryKey({ input }),
    queryFn: input === skipToken ? skipToken : () => orpc.flow.list.call(input),
    staleTime: Infinity,
  });
}

export function launchScriptQuery(input: FindLaunchScriptInput | null) {
  return orpc.flow.findLaunchScript.queryOptions({
    input: input ?? skipToken,
    staleTime: Infinity,
    refetchOnWindowFocus: "always",
  });
}

export function flowRunQuery(sessionId: string) {
  return queryOptions({
    queryKey: orpc.flow.run.queryKey({ input: { sessionId } }),
    queryFn: () => orpc.flow.run.call({ sessionId }),
    staleTime: Infinity,
  });
}

export function taskRunsQuery(taskIds: readonly string[]) {
  return queryOptions({
    queryKey: orpc.flow.taskRuns.queryKey({ input: { taskIds: [...taskIds] } }),
    queryFn: async () => {
      const calls: Promise<TaskRuns>[] = [];
      for (let from = 0; from < taskIds.length; from += TASK_RUNS_AT_MOST) {
        calls.push(
          orpc.flow.taskRuns.call({
            taskIds: taskIds.slice(from, from + TASK_RUNS_AT_MOST),
          }),
        );
      }
      return { runs: (await Promise.all(calls)).flatMap(({ runs }) => runs) };
    },
    staleTime: Infinity,
  });
}

export function runAgainQuery(runId: string, from: RunAgainFrom | null) {
  const input = { runId, from };
  return queryOptions({
    queryKey: orpc.flow.runAgainView.queryKey({ input }),
    queryFn: () => orpc.flow.runAgainView.call(input),
    gcTime: 0,
  });
}

export function flowRunStepQuery(runId: string, seq: number) {
  const input = { runId, seq };
  return queryOptions({
    queryKey: orpc.flow.runStep.queryKey({ input }),
    queryFn: () => orpc.flow.runStep.call(input),
    staleTime: Infinity,
  });
}

export function workflowPhasesQuery({
  runId,
  seq,
  running,
}: {
  runId: string;
  seq: number;
  running: boolean;
}) {
  const input = { runId, seq };
  return queryOptions({
    queryKey: [...orpc.flow.workflowPhases.queryKey({ input }), { running }],
    queryFn: () => orpc.flow.workflowPhases.call(input),
    staleTime: running ? 0 : Infinity,
    refetchInterval: running ? WORKFLOW_PHASES_REREAD_MS : false,
  });
}

export function stepsOfRunQuery(runId: string) {
  const input = { runId };
  return queryOptions({
    queryKey: orpc.flow.stepsOfRun.queryKey({ input }),
    queryFn: () => orpc.flow.stepsOfRun.call(input),
    staleTime: Infinity,
  });
}

export function scriptRunsQuery(runId: string) {
  const input = { runId };
  return queryOptions({
    queryKey: orpc.script.runs.queryKey({ input }),
    queryFn: () => orpc.script.runs.call(input),
    staleTime: Infinity,
  });
}

export function stepScriptRunQuery(input: StepScriptInput) {
  return queryOptions({
    queryKey: orpc.script.step.queryKey({ input }),
    queryFn: () => orpc.script.step.call(input),
    refetchOnWindowFocus: false,
  });
}

export function flowGroupsQuery() {
  return orpc.flow.groups.queryOptions({ staleTime: Infinity });
}

export function flowQuery(
  id: string,
  { from = "base", start = AT_DEFAULT }: FlowReadOptions = {},
) {
  return orpc.flow.get.queryOptions({
    input: { id, from, ...start },
    staleTime: Infinity,
  });
}

export function stepTestQuery(target: StepTestTarget) {
  return orpc.script.stepTest.queryOptions({
    input: target,
    staleTime: Infinity,
  });
}

export function stepTestPreparedQuery(target: StepTestTarget) {
  return orpc.flow.prepareStepTest.queryOptions({
    input: { flowId: target.flowId, stepId: target.stepId },
  });
}

export function flowDeletionQuery(id: string) {
  return orpc.flow.deletion.queryOptions({ input: { id } });
}

export function flowChangesQuery(input: FlowChangesInput) {
  return orpc.flow.changes.queryOptions({ input });
}

export function flowSuggestQuery(input: SuggestInput | null) {
  return queryOptions({
    queryKey: orpc.flow.suggest.queryKey({
      input: input === null ? skipToken : input,
    }),
    queryFn: input === null ? skipToken : () => orpc.flow.suggest.call(input),
    retry: false,
  });
}

export function outputStateQuery(input: RefreshOutputInput) {
  return queryOptions({
    queryKey: orpc.script.refreshOutput.queryKey({ input }),
    queryFn: () => orpc.script.refreshOutput.call(input),
    staleTime: OUTPUT_REFRESH_MS / 2,
    refetchInterval: OUTPUT_REFRESH_MS,
    refetchIntervalInBackground: false,
    retry: false,
  });
}

export function secretsQuery() {
  return orpc.flowSecret.list.queryOptions();
}
