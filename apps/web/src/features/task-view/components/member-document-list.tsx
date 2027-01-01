import type { ComponentProps } from "react";

import type { MemberTask } from "~/api/member-task.queries";
import { KeepDocuments } from "~/components/keep-documents";
import { DocumentList } from "~/features/task-view/components/document-list";
import { useKeepDocuments } from "~/hooks/use-keep-documents";
import { NO_STAYS, staysOf } from "~/lib/document-stay";
import { memberDocumentsOf } from "~/lib/member-document";

const NOTHING: ReadonlyMap<string, string> = new Map();

type MemberDocumentListProps = Omit<
  ComponentProps<typeof DocumentList>,
  "documents" | "failed" | "notShared" | "notSent" | "stays"
> & { memberTask: MemberTask | null; failed: boolean };

function KeepTaskDocuments({ memberTask }: { memberTask: MemberTask }) {
  const { task, documents } = memberTask;
  const keeping = useKeepDocuments({
    taskId: task.taskId,
    documents,
    archived: task.archivedAt !== null,
  });
  return <KeepDocuments keeping={keeping} />;
}

export function MemberDocumentList({
  memberTask,
  failed,
  ...list
}: MemberDocumentListProps) {
  const documents =
    memberTask === null ? null : memberDocumentsOf(memberTask.documents);
  return (
    <div className="flex flex-col gap-3">
      <DocumentList
        {...list}
        documents={documents}
        failed={failed}
        notShared={NOTHING}
        notSent={NOTHING}
        stays={
          memberTask === null || documents === null
            ? NO_STAYS
            : staysOf(documents, {
                documents: memberTask.documents,
                now: list.readAt,
              })
        }
      />
      {memberTask !== null && <KeepTaskDocuments memberTask={memberTask} />}
    </div>
  );
}
