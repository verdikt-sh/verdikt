import { useParams } from "@tanstack/react-router";

import { useWritePanel } from "~/features/reader/hooks/use-write-panel";
import { withTabAt } from "~/features/reader/lib/tab-moves";
import { takeLastClosedTab } from "~/features/reader/stores/closed-tabs";
import { comeBackTo } from "~/features/reader/stores/reading-positions";
import { memoryOf, readerKeyOf, restoreTab } from "~/lib/task-panels";

export function useReopenTab(): () => boolean {
  const write = useWritePanel();
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? null,
  });
  return () => {
    if (taskId === null) return false;
    const open = (memoryOf(taskId)?.tabs ?? []).map((tab) => tab.path);
    const closed = takeLastClosedTab(taskId, open);
    if (closed === null) return false;
    const { tab, index } = closed;
    restoreTab(taskId, tab);
    comeBackTo({
      key: readerKeyOf({ taskId, path: tab.path }),
      view: tab.view ?? "rendered",
    });
    write((search) => withTabAt(search, { path: tab.path, index }));
    return true;
  };
}
