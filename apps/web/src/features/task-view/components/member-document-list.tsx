import type { ComponentProps } from "react";

import type { MemberTask } from "~/api/member-task.queries";
import { DocumentList } from "~/features/task-view/components/document-list";
import { openCommentsOf, toDocuments } from "~/lib/member-document";

const NO_COMMENTS: ReadonlyMap<string, number> = new Map();

const NOTHING_HELD_BACK: ReadonlyMap<string, string> = new Map();

type MemberDocumentListProps = Omit<
  ComponentProps<typeof DocumentList>,
  "documents" | "failed" | "openComments" | "notShared"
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
      notShared={NOTHING_HELD_BACK}
      openComments={
        memberTask === null ? NO_COMMENTS : openCommentsOf(memberTask.documents)
      }
    />
  );
}
