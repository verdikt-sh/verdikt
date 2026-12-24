import type { TaskRun } from "@repo/sdk";
import { useState } from "react";

import { runAt } from "~/features/sidebar/lib/row-keys";
import {
  useRowMenu,
  useSidebarActions,
} from "~/features/sidebar/stores/sidebar";
import { type FlowSubject, useFlowEntries } from "~/hooks/use-flow-entries";
import { useMoveToOrganisation } from "~/hooks/use-move-to-organisation";
import type { RunRowAction } from "~/hooks/use-row-actions";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { type RowContext, type RowTarget, rowActions } from "~/lib/row-actions";

const RowMenu = loadedComponent(
  loadedCode(
    () =>
      import("~/features/sidebar/components/row-menu").then(
        (module) => module.RowMenu,
      ),
    "row menu",
  ),
);

const RunMenu = loadedComponent(
  loadedCode(
    () =>
      import("~/features/sidebar/components/run-menu").then(
        (module) => module.RunMenu,
      ),
    "run menu",
  ),
);

type SidebarMenusProps = {
  targetAt: (key: string) => RowTarget | null;
  runs: readonly TaskRun[];
  rowContext: RowContext;
  onRun: RunRowAction<unknown>;
};

export function SidebarMenus({
  targetAt,
  runs,
  rowContext,
  onRun,
}: SidebarMenusProps) {
  const menu = useRowMenu();
  const [lastKey, setLastKey] = useState<string | null>(null);
  if (menu !== null && menu.key !== lastKey) {
    setLastKey(menu.key);
  }
  const { closeMenu } = useSidebarActions();
  const target = menu === null ? null : targetAt(menu.key);
  const moves = useMoveToOrganisation();
  const flowEntries = useFlowEntries(flowSubjectOf(target), runs);
  if (lastKey === null) return null;

  const run = runAt(runs, lastKey);
  if (run !== null) {
    return (
      <RunMenu key={run.runId} point={menu} run={run} onClose={closeMenu} />
    );
  }
  return (
    <RowMenu
      menu={menu}
      target={target}
      actions={target === null ? [] : rowActions(target, rowContext)}
      onRun={onRun}
      onClose={closeMenu}
      moveTargets={target === null ? [] : moves.targetsOf(target.task)}
      onMoveToOrganisation={(task, organisation) => {
        moves.move(task.id, organisation);
      }}
      flowEntries={flowEntries.entries}
      onFlowEntry={flowEntries.run}
    />
  );
}

function flowSubjectOf(target: RowTarget | null): FlowSubject | null {
  if (target === null) {
    return null;
  }
  return {
    taskId: target.task.id,
    sessionId: target.kind === "session" ? target.session.id : null,
  };
}
