import type { ServerConnection, UnsentItem } from "@repo/sdk";

import { useUnsentItem } from "~/api/unsent.queries";
import { NotSentChip } from "~/components/not-sent-chip";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useUnsentActions } from "~/hooks/use-unsent-actions";

type NotSentMarkProps = {
  kind: UnsentItem["kind"];
  rowId: string;
  className?: string;
};

function Mark({
  item,
  connection,
  className,
}: {
  item: UnsentItem;
  connection: ServerConnection;
  className: string | undefined;
}) {
  return (
    <NotSentChip
      actions={useUnsentActions(item, connection)}
      className={className}
    />
  );
}

export function NotSentMark({ kind, rowId, className }: NotSentMarkProps) {
  const item = useUnsentItem(kind, rowId);
  const { connection } = useCurrentConnection();
  return item === null || connection === null ? null : (
    <Mark item={item} connection={connection} className={className} />
  );
}
