import type { Document, FileKind, FileRead, MemberDocument } from "@repo/sdk";
import {
  type QueryClient,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import type { ReaderSource } from "~/features/reader/lib/reader-document";
import { readsAgainWhile } from "~/features/reader/lib/unavailable-document";
import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { followAgainOnce } from "~/lib/follow-again-once";
import { orpc } from "~/lib/host";

type TaskFile = { taskId: string; path: string };

type TaskFiles = { taskId: string; paths: readonly string[] };

type TaskDocuments = {
  taskId: string;
  documents: readonly Document[] | null;
};

type MemberDocuments = {
  taskId: string;
  documents: readonly MemberDocument[] | null;
};

type Written = { path: string; at: string };

type WrittenFiles = {
  taskId: string;
  written: readonly Written[] | null;
  queryKeyOf: KeyOf;
};

type Follow = { queryClient: QueryClient; taskId: string; signal: AbortSignal };

export type CheckedPaths = ReadonlyMap<string, FileKind | null>;

const PATH_LIMIT = 1024;

const BATCH = 500;

type KeyOf = (file: TaskFile) => readonly unknown[];

const WRITTEN_AT = new WeakMap<QueryClient, Map<KeyOf, Map<string, string>>>();

function worktreeFilesQuery(taskId: string) {
  return orpc.document.listFiles.queryOptions({
    input: { taskId },
    staleTime: Infinity,
    refetchOnWindowFocus: "always",
  });
}

async function follow({ queryClient, taskId, signal }: Follow): Promise<void> {
  const { queryKey } = worktreeFilesQuery(taskId);
  const lists = await orpc.document.watchFiles.call(
    { taskId, after: 0 },
    { signal },
  );
  for await (const list of lists) {
    queryClient.setQueryData(queryKey, list);
  }
}

function batchesOf(paths: readonly string[]): string[][] {
  const wanted = [
    ...new Set(
      paths.filter((path) => path !== "" && path.length <= PATH_LIMIT),
    ),
  ];
  const batches: string[][] = [];
  for (let start = 0; start < wanted.length; start += BATCH) {
    batches.push(wanted.slice(start, start + BATCH));
  }
  return batches;
}

function fileContentQuery({ taskId, path }: TaskFile) {
  return orpc.document.readFile.queryOptions({
    input: { taskId, path },
    staleTime: Infinity,
    refetchOnWindowFocus: "always",
  });
}

function memberDocumentQuery({ taskId, path }: TaskFile) {
  return orpc.team.readDocument.queryOptions({
    input: { taskId, path },
    staleTime: Infinity,
  });
}

export function useFileContent(
  file: TaskFile,
  { source, canOpen }: { source: ReaderSource; canOpen: boolean },
) {
  return useQuery(
    source.kind === "member"
      ? {
          ...memberDocumentQuery(file),
          refetchInterval: readsAgainWhile(canOpen),
        }
      : { ...fileContentQuery(file), refetchOnMount: "always" },
  );
}

export function usePrefetchTabs({
  taskId,
  paths,
}: TaskFiles): readonly (FileRead | undefined)[] {
  return useQueries({
    queries: paths.map((path) => fileContentQuery({ taskId, path })),
    combine: (results) => results.map((result) => result.data),
  });
}

export function useKeepMemberDocuments({ taskId, paths }: TaskFiles): void {
  useQueries({
    queries: paths.map((path) => ({
      ...memberDocumentQuery({ taskId, path }),
      enabled: false,
    })),
  });
}

function writtenAtOf(
  queryClient: QueryClient,
  queryKeyOf: KeyOf,
): Map<string, string> {
  const kinds =
    WRITTEN_AT.get(queryClient) ?? new Map<KeyOf, Map<string, string>>();
  WRITTEN_AT.set(queryClient, kinds);
  const known = kinds.get(queryKeyOf) ?? new Map<string, string>();
  kinds.set(queryKeyOf, known);
  return known;
}

function useRereadWritten({ taskId, written, queryKeyOf }: WrittenFiles): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (written === null) return;
    const known = writtenAtOf(queryClient, queryKeyOf);
    for (const { path, at } of written) {
      const key = `${taskId}\n${path}`;
      const before = known.get(key);
      known.set(key, at);
      if (before !== undefined && before !== at) {
        void queryClient.invalidateQueries({
          queryKey: queryKeyOf({ taskId, path }),
        });
      }
    }
  }, [written, taskId, queryKeyOf, queryClient]);
}

function fileContentKey(file: TaskFile): readonly unknown[] {
  return fileContentQuery(file).queryKey;
}

function memberDocumentKey(file: TaskFile): readonly unknown[] {
  return memberDocumentQuery(file).queryKey;
}

export function useRereadChangedDocuments({
  taskId,
  documents,
}: TaskDocuments): void {
  useRereadWritten({
    taskId,
    written:
      documents?.map(({ path, modifiedAt }) => ({ path, at: modifiedAt })) ??
      null,
    queryKeyOf: fileContentKey,
  });
}

export function useRereadMemberDocuments({
  taskId,
  documents,
}: MemberDocuments): void {
  useRereadWritten({
    taskId,
    written:
      documents?.map(({ path, updatedAt }) => ({ path, at: updatedAt })) ??
      null,
    queryKeyOf: memberDocumentKey,
  });
}

export function useFollowWorktreeFiles(taskId: string, ready: boolean): void {
  const queryClient = useQueryClient();
  const connection = useHostConnectionStatus();
  const following = ready && connection === "connected";
  useEffect(() => {
    if (!following) {
      return;
    }
    const stop = new AbortController();
    void followAgainOnce(queryClient, {
      name: "files of the worktree",
      signal: stop.signal,
      follow: (signal) => follow({ queryClient, taskId, signal }),
      rereads: worktreeFilesQuery(taskId).queryKey,
    });
    return () => {
      stop.abort();
    };
  }, [following, taskId, queryClient]);
}

function sizeOf(list: { files: readonly string[]; truncated: boolean }) {
  return { count: list.files.length, truncated: list.truncated };
}

export function useWorktreeSize(taskId: string, ready: boolean) {
  return (
    useQuery({
      ...worktreeFilesQuery(taskId),
      enabled: ready,
      select: sizeOf,
      notifyOnChangeProps: ["data"],
    }).data ?? null
  );
}

export function useSearchedWorktreeFiles(
  worktree: { taskId: string; ready: boolean },
  searching: boolean,
): readonly string[] | null {
  const { taskId, ready } = worktree;
  return (
    useQuery({
      ...worktreeFilesQuery(taskId),
      enabled: ready && searching,
      subscribed: searching,
    }).data?.files ?? null
  );
}

export function useListWorktreeFilesAgain(taskId: string): () => void {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.refetchQueries({
      queryKey: worktreeFilesQuery(taskId).queryKey,
    });
  };
}

export function useCheckPaths(
  taskId: string,
): (paths: readonly string[]) => Promise<CheckedPaths> {
  const queryClient = useQueryClient();
  return async (paths) => {
    const checked = await Promise.all(
      batchesOf(paths).map((batch) =>
        queryClient.query(
          orpc.document.checkPaths.queryOptions({
            input: { taskId, paths: batch },
          }),
        ),
      ),
    );
    return new Map(
      checked.flatMap((batch) =>
        batch.paths.map(({ path, kind }) => [path, kind] as const),
      ),
    );
  };
}
