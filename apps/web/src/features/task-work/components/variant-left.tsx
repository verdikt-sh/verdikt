import type { Task } from "@repo/sdk";

import { useDocumentList } from "~/api/document.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { WorkTitle } from "~/components/work-title";
import { VariantLeftView } from "~/features/task-work/components/variant-left-view";
import { useNow } from "~/hooks/use-now";
import type { LeftVariant } from "~/lib/step-runs";
import { variantDotOf } from "~/lib/step-variants";

function transcriptOf(task: Task, { target }: LeftVariant) {
  const session =
    target.kind === "session"
      ? task.sessions.find(({ id }) => id === target.sessionId)
      : undefined;
  return session === undefined
    ? null
    : {
        sessionId: session.id,
        title: session.title,
        at: session.lastActiveAt,
      };
}

export function VariantLeft({ task, left }: { task: Task; left: LeftVariant }) {
  const now = useNow();
  const listed = useDocumentList(task.id, true).data ?? [];
  const folder = left.variant.documents;
  const documents =
    folder === null
      ? []
      : listed
          .filter(({ name }) => name.startsWith(`${folder}/`))
          .map(({ name, path }) => ({ name, path }));
  return (
    <>
      <HeaderPortal slot="title">
        <WorkTitle taskId={task.id} title={task.title} />
      </HeaderPortal>
      <VariantLeftView
        taskId={task.id}
        label={left.variant.label}
        colour={variantDotOf(left.variant)}
        documents={documents}
        transcript={transcriptOf(task, left)}
        now={now}
      />
    </>
  );
}
