import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import {
  areDefaultKeys,
  keysSaid,
  pressTyped,
} from "@repo/host/command/shortcut-keys";
import {
  keysOf,
  refuseTaken,
  shortcutNamed,
  shortcutsNow,
} from "@repo/host/command/shortcut-names";
import {
  bindingsIn,
  bindingsOn,
  chordOf,
  chordRefusal,
  type Keymap,
  type ListedShortcut,
  refusalWords,
  type WantedChords,
  withChords,
} from "@repo/sdk/electron-bridge";

const HELP = "verdikt help shortcut set";
const NONE = "none";

function wantedOf(
  id: ListedShortcut["id"],
  { keys, platform }: { keys: string; platform: string },
): WantedChords {
  if (keys === NONE) {
    return { id, chords: [], press: null };
  }
  const press = pressTyped(keys);
  if (press === null) {
    throw mistyped(
      `"${keys}" names no keys. Write them as cmd+shift+k, ctrl+tab or none.`,
      HELP,
    );
  }
  const refusal = chordRefusal(press, platform);
  if (refusal !== null) {
    throw mistyped(
      `"${keys}" cannot be used: ${refusalWords(refusal, { platform, press })}.`,
      HELP,
    );
  }
  return { id, chords: [chordOf(press, null)], press };
}

function undoOf(shortcut: ListedShortcut, keymap: Keymap): string {
  const before = bindingsIn(keymap, shortcut.id);
  if (areDefaultKeys(before, bindingsOn(shortcut, keymap.platform))) {
    return ` Undo: verdikt shortcut reset ${shortcut.id}`;
  }
  const [only, ...others] = before;
  if (others.length > 0) {
    return "";
  }
  return ` Undo: verdikt shortcut set ${shortcut.id} ${only === undefined ? NONE : keysSaid(only, keymap.platform)}`;
}

export class ShortcutSetRunner implements CommandRunner<"shortcut set"> {
  public async plan({
    words: { id: word, keys },
    at: { host },
  }: RunnerInput<"shortcut set">): Promise<CommandPlan> {
    const { changes, keymap } = await shortcutsNow(host);
    const shortcut = shortcutNamed(word, keymap);
    const { id, label } = shortcut;
    const { platform } = keymap;
    const wanted = wantedOf(id, { keys, platform });
    refuseTaken(keymap, wanted);
    return {
      kind: "do",
      calls: [
        planned("preference.set", {
          input: {
            name: "shortcuts",
            value: withChords(changes, { keymap, wanted }),
          },
          about: { title: label, detail: `Keys: ${keys}` },
        }),
      ],
      after: async () => {
        const now = await shortcutsNow(host);
        const said = keysOf(id, now.keymap);
        return {
          data: { id, label, keys: said },
          text: `${quoted(label)} answers ${said}.${undoOf(shortcut, keymap)}`,
        };
      },
    };
  }
}
