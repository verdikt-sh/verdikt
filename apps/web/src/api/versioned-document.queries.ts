import { useQuery } from "@tanstack/react-query";

import { useOpenCommentCounts } from "~/api/comment.queries";
import { useTaskRuns } from "~/api/flow.queries";
import {
  type VersionedDocument,
  versionedDocumentsOf,
} from "~/lib/document-versions";
import { documentListQuery } from "~/lib/host-queries";

const NO_TASK = "";

export function useVersionedDocuments(
  taskId: string | null,
): readonly VersionedDocument[] | null {
  const { data } = useQuery({
    ...documentListQuery(taskId ?? NO_TASK),
    enabled: false,
  });
  const runs = useTaskRuns(taskId === null ? [] : [taskId]);
  const openComments = useOpenCommentCounts(taskId ?? NO_TASK, {
    enabled: taskId !== null,
  });
  return taskId === null || data === undefined
    ? null
    : versionedDocumentsOf({
        documents: data.documents,
        variantDocuments: data.variantDocuments,
        runs,
        openComments,
      });
}
