import type { ServerConnection, UnsentItem } from "@repo/sdk";
import { CloudOff } from "lucide-react";

import { useNotShared } from "~/api/document-sharing.queries";
import { useUnsentDocuments } from "~/api/unsent.queries";
import { Banner } from "~/components/ui/banner";
import type { CopyControl } from "~/features/reader/hooks/use-reader-copy";
import { useCurrentConnection } from "~/hooks/use-current-connection";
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
  connection,
  copyPath,
}: {
  item: UnsentItem;
  connection: ServerConnection;
  copyPath: CopyControl | null;
}) {
  const { reason, triedAgain, main } = useUnsentActions(item, connection);
  return (
    <Banner
      tone="warning"
      role="status"
      fit="wrap"
      icon={<CloudOff aria-hidden="true" className="text-warning" />}
      title={`${UNSENT_TEXTS.mark}.`}
      note={triedAgain ? `${reason} ${UNSENT_TEXTS.triedAgain}` : reason}
      actions={[
        main,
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
  const { connection } = useCurrentConnection();
  return item === null ||
    connection === null ||
    item.deleted ||
    heldBack ? null : (
    <Said item={item} connection={connection} copyPath={copyPath} />
  );
}
