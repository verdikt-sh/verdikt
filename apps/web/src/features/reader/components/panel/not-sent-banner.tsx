import type { UnsentItem } from "@repo/sdk";
import { CloudOff } from "lucide-react";

import { useNotShared } from "~/api/document-sharing.queries";
import { useUnsentDocuments } from "~/api/unsent.queries";
import { Banner } from "~/components/ui/banner";
import type { CopyControl } from "~/features/reader/hooks/use-reader-copy";
import { useUnsentActions } from "~/hooks/use-unsent-actions";
import { pathInTaskFolder } from "~/lib/task-folder";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type NotSentBannerProps = {
  taskId: string;
  path: string;
  copyPath: CopyControl | null;
};

function Said({
  item,
  copyPath,
}: {
  item: UnsentItem;
  copyPath: CopyControl | null;
}) {
  const { reason, triedAgain, main } = useUnsentActions(item);
  return (
    <Banner
      tone="warning"
      role="status"
      fit="wrap"
      icon={<CloudOff aria-hidden="true" className="text-warning" />}
      title={`${UNSENT_TEXTS.mark}.`}
      note={triedAgain ? `${reason} ${UNSENT_TEXTS.triedAgain}` : reason}
      actions={[
        ...(main === null ? [] : [main]),
        ...(copyPath === null
          ? []
          : [
              {
                label: copyPath.copied ? "Copied" : "Copy path",
                onClick: copyPath.copy,
              },
            ]),
      ]}
    />
  );
}

export function NotSentBanner({ taskId, path, copyPath }: NotSentBannerProps) {
  const item =
    useUnsentDocuments(taskId).find((unsent) => unsent.path === path) ?? null;
  const heldBack = useNotShared(taskId).has(pathInTaskFolder(path) ?? "");
  return item === null || item.deleted || heldBack ? null : (
    <Said item={item} copyPath={copyPath} />
  );
}
