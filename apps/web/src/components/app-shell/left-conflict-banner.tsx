import { TriangleAlert } from "lucide-react";

import { useLeftConflict } from "~/api/variant.queries";
import { Banner } from "~/components/ui/banner";
import { usePutFilesBack } from "~/hooks/use-put-files-back";
import { messageOf } from "~/lib/messages";
import { namedFiles } from "~/lib/restore-steps";

export function LeftConflictBanner({
  taskId,
  edge,
}: {
  taskId: string;
  edge: "top" | "around";
}) {
  const conflict = useLeftConflict(taskId);
  const { puttingBack, putBack } = usePutFilesBack(taskId);
  if (conflict === null) {
    return null;
  }
  const { files, restorable } = conflict;
  const { text, detail } = messageOf(
    files.length === 1 ? "FLOW_STEP.CONFLICT_LEFT" : "FLOW_STEP.CONFLICTS_LEFT",
    { files: namedFiles(files) },
  );
  return (
    <Banner
      tone="warning"
      role="status"
      edge={edge}
      icon={<TriangleAlert aria-hidden="true" />}
      title={text}
      detail={restorable ? detail : undefined}
      actions={
        restorable
          ? [
              {
                label: "Put the files back",
                busy: puttingBack,
                onClick: putBack,
              },
            ]
          : []
      }
    />
  );
}
