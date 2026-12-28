import type { UnsentItem } from "@repo/sdk";

import { useUnsentItem } from "~/api/unsent.queries";
import { NotSentChip } from "~/components/not-sent-chip";
import { useUnsentActions } from "~/hooks/use-unsent-actions";

type NotSentMarkProps = {
  kind: UnsentItem["kind"];
  rowId: string;
  className?: string;
};

function Mark({
  item,
  className,
}: {
  item: UnsentItem;
  className: string | undefined;
}) {
  return <NotSentChip actions={useUnsentActions(item)} className={className} />;
}

export function NotSentMark({ kind, rowId, className }: NotSentMarkProps) {
  const item = useUnsentItem(kind, rowId);
  return item === null ? null : <Mark item={item} className={className} />;
}
