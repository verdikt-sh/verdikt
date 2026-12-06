import { KeepTaskPanelCommand } from "@repo/core/modules/task-panel/commands/keep-task-panel/keep-task-panel.command";
import { ListTaskPanelsQuery } from "@repo/core/modules/task-panel/queries/list-task-panels/list-task-panels.query";
import type { ListTaskPanelsResponseDto } from "@repo/core/modules/task-panel/queries/list-task-panels/list-task-panels.response.dto";
import type { TaskPanelDone, TaskPanelList } from "@repo/sdk";
import type { TaskPanel } from "@repo/sdk/task-panel";

export function toListTaskPanelsQuery(): ListTaskPanelsQuery {
  return new ListTaskPanelsQuery();
}

export function toTaskPanels(panels: ListTaskPanelsResponseDto): TaskPanelList {
  return {
    panels: panels.map((panel) => ({
      taskId: panel.taskId,
      tabs: panel.tabs.map((tab) => ({
        path: tab.path,
        view: tab.view,
        at: tab.at,
        lines: tab.lines,
        scroll: tab.scroll,
        thread: tab.thread,
      })),
      active: panel.active,
      full: panel.full,
      dw: panel.dw,
      search: panel.search,
      viewPosition: panel.viewPosition,
      lastSessionId: panel.lastSessionId,
      savedAt: panel.savedAt,
    })),
  };
}

export function toKeepTaskPanelCommand(input: TaskPanel): KeepTaskPanelCommand {
  return new KeepTaskPanelCommand({
    taskId: input.taskId,
    tabs: input.tabs,
    active: input.active,
    full: input.full,
    dw: input.dw,
    search: input.search,
    viewPosition: input.viewPosition,
    lastSessionId: input.lastSessionId,
    savedAt: input.savedAt,
  });
}

export function toTaskPanelDone(_done: void): TaskPanelDone {
  return null;
}
