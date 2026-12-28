import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import {
  keysOf,
  refuseTaken,
  shortcutNamed,
  shortcutsNow,
} from "@repo/host/command/shortcut-names";
import {
  defaultsOf,
  withChords,
  withDefaults,
} from "@repo/sdk/electron-bridge";

export class ShortcutResetRunner implements CommandRunner<"shortcut reset"> {
  public async plan({
    words: { id: word },
    at: { host },
  }: RunnerInput<"shortcut reset">): Promise<CommandPlan> {
    const { changes, keymap } = await shortcutsNow(host);
    const { platform } = keymap;
    if (word === null) {
      return {
        kind: "do",
        calls: [
          planned("preference.set", {
            input: {
              name: "shortcuts",
              value: withDefaults(changes, platform),
            },
            about: { title: "every shortcut" },
          }),
        ],
        after: () =>
          Promise.resolve({
            data: { reset: "all" },
            text: "Every shortcut has its first keys again.",
          }),
      };
    }
    const { id, label } = shortcutNamed(word, keymap);
    const wanted = defaultsOf(id, platform);
    refuseTaken(keymap, wanted);
    return {
      kind: "do",
      calls: [
        planned("preference.set", {
          input: {
            name: "shortcuts",
            value: withChords(changes, { keymap, wanted }),
          },
          about: { title: label },
        }),
      ],
      after: async () => {
        const keys = keysOf(id, (await shortcutsNow(host)).keymap);
        return {
          data: { id, label, keys },
          text: `${quoted(label)} answers ${keys} again.`,
        };
      },
    };
  }
}
