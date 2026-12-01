import type { ComponentProps } from "react";

import type { MemberTask } from "~/api/member-task.queries";
import { DocumentList } from "~/features/task-view/components/document-list";
import { openCommentsOf, toDocuments } from "~/lib/member-document";

const NO_COMMENTS: ReadonlyMap<string, number> = new Map();

type MemberDocumentListProps = Omit<
  ComponentProps<typeof DocumentList>,
  "documents" | "failed" | "openComments"
> & { memberTask: MemberTask | null; failed: boolean };

export function MemberDocumentList({
  memberTask,
  failed,
  ...list
}: MemberDocumentListProps) {
  return (
    <DocumentList
      {...list}
      documents={memberTask === null ? null : toDocuments(memberTask.documents)}
      failed={failed}
      openComments={
        memberTask === null ? NO_COMMENTS : openCommentsOf(memberTask.documents)
      }
    />
  );
}
