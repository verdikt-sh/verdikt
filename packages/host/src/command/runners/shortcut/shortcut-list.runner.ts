import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";
import { keysOf, shortcutsNow } from "@repo/host/command/shortcut-names";
import { isChanged, listedOn } from "@repo/sdk/electron-bridge";

export class ShortcutListRunner implements CommandRunner<"shortcut list"> {
  public async plan({
    at: { host },
  }: RunnerInput<"shortcut list">): Promise<CommandPlan> {
    const { changes, keymap } = await shortcutsNow(host);
    const { platform } = keymap;
    const rows = listedOn(platform).map(({ id, label, editable }) => ({
      id,
      label,
      keys: keysOf(id, keymap),
      changed: isChanged(id, { platform, changes }),
      editable,
    }));
    return show(
      { shortcuts: rows },
      table(rows, {
        none: "No shortcut.",
        columns: [
          { head: "id", cell: ({ id }) => id, whole: true },
          { head: "does", cell: ({ label }) => label },
          { head: "keys", cell: ({ keys }) => keys },
          { head: "changed", cell: ({ changed }) => changed },
          { head: "can change", cell: ({ editable }) => editable },
        ],
      }),
    );
  }
}
