import { useMemberDocumentKeeping } from "~/api/member-task.queries";
import { useServer } from "~/api/server.queries";
import type { ReaderSource } from "~/features/reader/lib/reader-document";

export function useMemberDocumentState(
  { taskId, path }: { taskId: string; path: string },
  source: ReaderSource,
): { isAway: boolean; canOpen: boolean } {
  const keeping = useMemberDocumentKeeping(
    source.kind === "member" ? taskId : null,
    path,
  );
  const connections = useServer().data?.connections ?? [];
  const isAway = keeping?.isAway === true;
  return {
    isAway,
    canOpen:
      (keeping !== null && !isAway) ||
      connections.some(({ link }) => link !== "unreachable"),
  };
}
