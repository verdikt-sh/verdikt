import type { ArchivedAutomations, ArchivedRun } from "@repo/sdk";
import type {
  ArchivedTaskView,
  ConversationDownload,
  ConversationRead,
  DownloadConversationInput,
} from "@repo/sdk/archive";
import { useQuery } from "@tanstack/react-query";

import { useShownSpace } from "~/hooks/use-current-organisation";
import {
  ARCHIVED_RUNS_PER_PAGE,
  archivedAutomationsQuery,
  archivedDocumentBytesQuery,
  archivedDocumentQuery,
  archivedDocumentsQuery,
  archivedRunsQuery,
  archivedTaskQuery,
  conversationsHereQuery,
  downloadConversationQuery,
  serverConversationsQuery,
  sessionConversationQuery,
} from "~/lib/archived-queries";
import {
  type ConversationLoss,
  type ConversationPlace,
  asksAgain,
  placeOnServer,
} from "~/lib/conversation-place";

export type ArchivedPath = { taskId: string; path: string };

export type ConversationPlaces = {
  of: ReadonlyMap<string, ConversationPlace>;
  asking: boolean;
  askAgain: () => void;
};

type Closed = {
  kind: "closed";
  why: ConversationLoss | "corrupted" | "not-downloaded";
  orgId: string | null;
  tryAgain: () => void;
};

export type OpenedConversation =
  | { kind: "loading" | "not-loaded" }
  | { kind: "read"; conversation: NonNullable<ConversationRead> }
  | { kind: "downloading"; orgId: string | null }
  | Closed;

const NOT_DOWNLOADED: Record<ConversationDownload["ended"], Closed["why"]> = {
  "app-outdated": "app-outdated",
  corrupted: "corrupted",
  downloaded: "not-downloaded",
  interrupted: "not-downloaded",
  "not-kept": "not-kept",
  "not-shared": "not-here",
  pruned: "pruned",
  "server-away": "server-away",
  "server-outdated": "server-outdated",
  "signed-out": "signed-out",
  "too-large": "too-large",
};

export function useArchivedTask(taskId: string) {
  return useQuery(archivedTaskQuery(taskId));
}

export function useArchivedDocuments(taskId: string) {
  return useQuery(archivedDocumentsQuery(taskId));
}

export function useArchivedDocument(file: ArchivedPath) {
  return useQuery(archivedDocumentQuery(file));
}

export function useArchivedDocumentBytes(file: ArchivedPath) {
  return useQuery(archivedDocumentBytesQuery(file));
}

export function useConversationsHere(): ReadonlySet<string> | null {
  const { data } = useQuery(conversationsHereQuery());
  return data === undefined
    ? null
    : new Set([...data.sessions, ...data.conversationTasks]);
}

export function useConversationPlaces({
  id,
  orgId,
  sessions,
}: Pick<ArchivedTaskView, "id" | "orgId" | "sessions">): ConversationPlaces {
  const asks =
    orgId !== null && sessions.some(({ hasConversation }) => !hasConversation);
  const server = useQuery({ ...serverConversationsQuery(id), enabled: asks });
  return {
    of: new Map(
      sessions.map((session) => [
        session.id,
        session.hasConversation
          ? "here"
          : asks
            ? placeOnServer(server, session.id)
            : "not-here",
      ]),
    ),
    asking: server.isFetching,
    askAgain: () => {
      void server.refetch();
    },
  };
}

export function useOpenedConversation(
  at: DownloadConversationInput,
): OpenedConversation {
  const read = useQuery(sessionConversationQuery(at.sessionId));
  const gone = read.data === null;
  const server = useQuery({
    ...serverConversationsQuery(at.taskId),
    enabled: gone,
  });
  const place = placeOnServer(server, at.sessionId);
  const download = useQuery({
    ...downloadConversationQuery(at),
    enabled: gone && place === "on-server",
  });
  const orgId = server.data?.orgId ?? null;
  if (read.data === undefined) {
    return { kind: read.isError ? "not-loaded" : "loading" };
  }
  if (read.data !== null) return { kind: "read", conversation: read.data };
  if (download.isFetching) return { kind: "downloading", orgId };
  if (download.isError || download.data !== undefined) {
    return {
      kind: "closed",
      why: download.isError ? "not-downloaded" : NOT_DOWNLOADED[download.data],
      orgId,
      tryAgain: () => {
        void download.refetch();
      },
    };
  }
  if (
    place === "asking" ||
    place === "on-server" ||
    (server.isFetching && asksAgain(place))
  ) {
    return { kind: "loading" };
  }
  return {
    kind: "closed",
    why: place,
    orgId,
    tryAgain: () => {
      void server.refetch();
    },
  };
}

export function useArchivedAutomations(search: string): {
  automations: ArchivedAutomations | null;
  failed: boolean;
} {
  const space = useShownSpace();
  const query = useQuery({
    ...archivedAutomationsQuery(space.current, search),
    enabled: !space.isPending,
  });
  return { automations: query.data ?? null, failed: query.isError };
}

export function useArchivedRun({
  automationId,
  search,
  index,
}: {
  automationId: string;
  search: string;
  index: number;
}): { run: ArchivedRun | null; failed: boolean } {
  const page = Math.floor(index / ARCHIVED_RUNS_PER_PAGE);
  const space = useShownSpace();
  const { data, isError } = useQuery({
    ...archivedRunsQuery({ automationId, orgId: space.current, search, page }),
    enabled: !space.isPending,
    select: ({ runs }) => runs[index % ARCHIVED_RUNS_PER_PAGE] ?? null,
  });
  return { run: data ?? null, failed: isError && data === undefined };
}
