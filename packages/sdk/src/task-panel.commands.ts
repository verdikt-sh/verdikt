import type { CommandsOf } from "./command-card.js";
import type { taskPanelContract } from "./task-panel.contract.js";

export const taskPanelCommands = {
  list: {
    none: "window",
    because: "Says which tabs the panel of a task has open on this window",
  },
  keep: {
    none: "window",
    because: "Remembers the tabs and the scroll of the panel of a task",
  },
} as const satisfies CommandsOf<typeof taskPanelContract>;
