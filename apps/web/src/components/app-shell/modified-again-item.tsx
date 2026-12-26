import type { ReactNode } from "react";

import { useRunAgainView } from "~/api/flow.queries";
import { ContextMenuItem } from "~/components/ui/context-menu";
import { DropdownMenuItem } from "~/components/ui/dropdown-menu";
import { messageOf } from "~/lib/messages";
import { modifiedRefusalOf } from "~/lib/run-again";

const ITEMS = { dropdown: DropdownMenuItem, context: ContextMenuItem };

export function ModifiedAgainItem({
  menu,
  runId,
  icon = null,
  onPick,
}: {
  menu: keyof typeof ITEMS;
  runId: string;
  icon?: ReactNode;
  onPick: () => void;
}) {
  const Item = ITEMS[menu];
  const { view, failed } = useRunAgainView(runId, "worktree");
  const reason =
    view === null
      ? messageOf(
          failed ? "FLOW.RUN_AGAIN_NOT_COMPARED" : "FLOW.RUN_AGAIN_COMPARING",
        ).text
      : modifiedRefusalOf(view);
  return (
    <Item disabled={reason !== null} onSelect={onPick}>
      {icon}
      <span className="flex min-w-0 flex-col">
        <span className="whitespace-nowrap">
          Run again with the modified flow…
        </span>
        {reason === null ? null : (
          <span className="text-detail-muted">{reason}</span>
        )}
      </span>
    </Item>
  );
}
