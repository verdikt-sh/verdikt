import type { RunnersOf } from "@repo/host/command/command-plan";
import { ShortcutListRunner } from "@repo/host/command/runners/shortcut/shortcut-list.runner";
import { ShortcutResetRunner } from "@repo/host/command/runners/shortcut/shortcut-reset.runner";
import { ShortcutSetRunner } from "@repo/host/command/runners/shortcut/shortcut-set.runner";

export const shortcutRunners: RunnersOf<"shortcut"> = {
  "shortcut list": new ShortcutListRunner(),
  "shortcut set": new ShortcutSetRunner(),
  "shortcut reset": new ShortcutResetRunner(),
};
