import type {
  ArchivedAutomations,
  ArchivedRunPage,
  ArchivedRunsInput,
  DocumentPathInput,
  Occurrence,
} from "@repo/sdk";
import type { DownloadConversationInput } from "@repo/sdk/archive";
import { isRunFound } from "@repo/sdk/automation-title";
import {
  keepPreviousData,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";
import type { Space } from "~/lib/in-space";

export const ARCHIVED_RUNS_PER_PAGE = 50;

const SCROLLED_PAST_MS = 50;

const CONVERSATIONS_HERE = "conversationsHere";

export function archivedTaskQuery(taskId: string) {
  return orpc.archive.task.queryOptions({ input: { taskId } });
}

export function archivedDocumentsQuery(taskId: string) {
  return orpc.archive.documents.queryOptions({ input: { taskId } });
}

export function archivedDocumentQuery(input: DocumentPathInput) {
  return orpc.archive.readDocument.queryOptions({ input });
}

export function archivedDocumentBytesQuery(input: DocumentPathInput) {
  return orpc.archive.readDocumentBytes.queryOptions({
    input,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function sessionConversationQuery(sessionId: string) {
  return orpc.archive.conversation.queryOptions({ input: { sessionId } });
}

export function conversationsHereQuery() {
  return orpc.archive.conversationsHere.queryOptions({
    meta: { reads: CONVERSATIONS_HERE },
  });
}

export function serverConversationsQuery(taskId: string) {
  return orpc.archive.serverConversations.queryOptions({ input: { taskId } });
}

export function downloadConversationQuery(input: DownloadConversationInput) {
  return queryOptions({
    queryKey: orpc.archive.downloadConversation.queryKey({ input }),
    queryFn: async ({ client }) => {
      const { ended } = await orpc.archive.downloadConversation.call(input);
      if (ended === "downloaded") {
        await client.query({
          ...sessionConversationQuery(input.sessionId),
          staleTime: 0,
        });
        client.removeQueries({ queryKey: conversationsHereQuery().queryKey });
        void client.invalidateQueries({
          queryKey: archivedTaskQuery(input.taskId).queryKey,
        });
      }
      return ended;
    },
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function archivedAutomationsQuery(orgId: Space, search: string) {
  return orpc.automation.archived.queryOptions({
    input: { search, orgId },
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });
}

function stillWanted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, SCROLLED_PAST_MS);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

export function archivedRunsQuery({
  page,
  ...input
}: Pick<ArchivedRunsInput, "automationId" | "orgId" | "search"> & {
  page: number;
}) {
  const paged = {
    ...input,
    skip: page * ARCHIVED_RUNS_PER_PAGE,
    limit: ARCHIVED_RUNS_PER_PAGE,
  };
  return queryOptions({
    queryKey: orpc.automation.archivedRuns.queryKey({ input: paged }),
    queryFn: async ({ signal }) => {
      if (paged.skip > 0) {
        await stillWanted(signal);
      }
      return orpc.automation.archivedRuns.call(paged, { signal });
    },
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

function withoutRunIn(
  archived: ArchivedAutomations,
  { automationId: id, namedAt }: Occurrence,
): ArchivedAutomations {
  return {
    ...archived,
    automations: archived.automations.flatMap((automation) => {
      if (automation.automationId !== id) {
        return [automation];
      }
      return automation.runs <= 1
        ? []
        : [
            {
              ...automation,
              runs: automation.runs - 1,
              runsFound:
                automation.runsFound -
                (isRunFound(new Date(namedAt), archived.search) ? 1 : 0),
            },
          ];
    }),
  };
}

export async function takeOutArchivedRun(
  queryClient: QueryClient,
  taskId: string,
): Promise<void> {
  const pages = { queryKey: orpc.automation.archivedRuns.key() };
  const groups = { queryKey: orpc.automation.archived.key() };
  await Promise.all([
    queryClient.cancelQueries(pages),
    queryClient.cancelQueries(groups),
  ]);
  const run = queryClient
    .getQueriesData<ArchivedRunPage>(pages)
    .flatMap(([, page]) => page?.runs ?? [])
    .find(({ occurrence }) => occurrence.task?.id === taskId);
  if (run === undefined) {
    return;
  }
  const { occurrence: taken } = run;
  queryClient.setQueriesData<ArchivedRunPage>(pages, (page) =>
    page === undefined
      ? page
      : {
          runs: page.runs.filter(
            ({ occurrence }) => occurrence.id !== taken.id,
          ),
        },
  );
  queryClient.setQueriesData<ArchivedAutomations>(groups, (archived) =>
    archived === undefined ? archived : withoutRunIn(archived, taken),
  );
}

export async function invalidateArchived(
  queryClient: QueryClient,
): Promise<void> {
  queryClient.removeQueries({ queryKey: orpc.archive.key(), type: "inactive" });
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: orpc.task.archived.key() }),
    queryClient.invalidateQueries({ queryKey: orpc.automation.archived.key() }),
    queryClient.invalidateQueries({
      queryKey: orpc.automation.archivedRuns.key(),
    }),
    queryClient.invalidateQueries({
      predicate: ({ meta }) => meta?.reads === CONVERSATIONS_HERE,
    }),
  ]);
}
