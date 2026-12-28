import type { ComponentProps } from "react";

import type { MemberTask } from "~/api/member-task.queries";
import { DocumentList } from "~/features/task-view/components/document-list";
import { memberDocumentsOf } from "~/lib/member-document";

const NOTHING: ReadonlyMap<string, string> = new Map();

type MemberDocumentListProps = Omit<
  ComponentProps<typeof DocumentList>,
  "documents" | "failed" | "notShared" | "notSent"
> & { memberTask: MemberTask | null; failed: boolean };

export function MemberDocumentList({
  memberTask,
  failed,
  ...list
}: MemberDocumentListProps) {
  return (
    <DocumentList
      {...list}
      documents={
        memberTask === null ? null : memberDocumentsOf(memberTask.documents)
      }
      failed={failed}
      notShared={NOTHING}
      notSent={NOTHING}
    />
  );
}
