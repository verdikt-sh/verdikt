import type { ReadingHost } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { type NamedObject, objectNamed } from "@repo/host/command/object-names";
import { keysSaid } from "@repo/host/command/shortcut-keys";
import {
  bindingsIn,
  type Keymap,
  keymapOf,
  type ListedShortcut,
  listedOn,
  namesOf,
  ownersOf,
  type ShortcutChanges,
  type WantedChords,
} from "@repo/sdk/electron-bridge";

const LIST = "verdikt shortcut list";

interface NamedShortcut extends NamedObject {
  readonly shortcut: ListedShortcut;
}

export interface ShortcutsNow {
  readonly changes: ShortcutChanges;
  readonly keymap: Keymap;
}

export async function shortcutsNow(host: ReadingHost): Promise<ShortcutsNow> {
  const [{ shortcuts }, { platform }] = await Promise.all([
    host.preference.get(),
    host.system.info(),
  ]);
  return { changes: shortcuts, keymap: keymapOf(platform, shortcuts) };
}

export function shortcutNamed(
  word: string,
  { platform }: Keymap,
): ListedShortcut {
  const { shortcut } = objectNamed<NamedShortcut>(word, {
    kind: "shortcut",
    list: LIST,
    objects: listedOn(platform).map((one) => ({
      id: one.id,
      title: one.label,
      shortcut: one,
    })),
  });
  if (!shortcut.editable) {
    throw new CommandRefusal({
      code: "COMMAND.NOT_POSSIBLE_NOW",
      message: `The keys of "${shortcut.label}" cannot be changed.`,
      help: LIST,
    });
  }
  return shortcut;
}

export function keysOf(id: ListedShortcut["id"], keymap: Keymap): string {
  const said = bindingsIn(keymap, id).map((binding) =>
    keysSaid(binding, keymap.platform),
  );
  return said.length === 0 ? "none" : said.join(", ");
}

export function refuseTaken(keymap: Keymap, wanted: WantedChords): void {
  const owners = ownersOf({ keymap, wanted });
  if (owners.length > 0) {
    throw new CommandRefusal({
      code: "COMMAND.SHORTCUT_TAKEN",
      message: `These keys already do ${namesOf(owners)} (${owners.map(({ id }) => id).join(", ")}). Give it other keys first.`,
      help: LIST,
    });
  }
}
