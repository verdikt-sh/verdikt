import type { Task } from "@repo/sdk";

import { useDocumentList } from "~/api/document.queries";
import { useVariantStep } from "~/api/variant.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { WorkTitle } from "~/components/work-title";
import { VariantLeftView } from "~/features/task-work/components/variant-left-view";
import { VariantProduced } from "~/features/task-work/components/variant-produced";
import type { LeftVariant } from "~/lib/left-variants";
import { variantDotOf } from "~/lib/step-variants";
import { stepOfVariants } from "~/lib/variant-step";

export function VariantLeft({ task, left }: { task: Task; left: LeftVariant }) {
  const listed = useDocumentList(task.id, true).data ?? [];
  const { label, dir, documents: folder } = left.variant;
  const step = stepOfVariants([left.variant]);
  const read = useVariantStep(step === null ? null : { taskId: task.id, step });
  const documents =
    folder === null
      ? []
      : listed
          .filter(({ name }) => name.startsWith(`${folder}/`))
          .map(({ name, path }) => ({ name, path }));
  return (
    <>
      <HeaderPortal slot="title">
        <WorkTitle taskId={task.id} title={task.title} last />
      </HeaderPortal>
      <VariantLeftView
        label={label}
        kept={left.kept}
        colour={variantDotOf(left.variant)}
        documents={documents}
        changes={
          dir === null ? null : (
            <VariantProduced
              label={label}
              dir={dir}
              read={read}
              documentsShown={documents.length === 0}
            />
          )
        }
      />
    </>
  );
}
