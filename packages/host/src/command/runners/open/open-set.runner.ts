import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { appNamed } from "@repo/host/command/open-in-names";
import type { OpenInItem } from "@repo/sdk";

const HELP = "verdikt help open set";

interface Change {
  readonly items: OpenInItem[];
  readonly text: string;
}

export class OpenSetRunner implements CommandRunner<"open set"> {
  public async plan(input: RunnerInput<"open set">): Promise<CommandPlan> {
    const { words, options, at } = input;
    const { items, text } = await this.changed(input);
    const command = words["shell-command"];
    return {
      kind: "do",
      calls: [
        planned("openIn.save", {
          input: { items },
          about: {
            title: words.name,
            detail:
              options.hide ||
              options.show ||
              options.remove ||
              options.rename !== null
                ? text
                : `Command: ${command ?? ""}`,
          },
        }),
      ],
      after: async () => ({ data: await at.host.openIn.list(), text }),
    };
  }

  private async changed({
    words: { name, "shell-command": command },
    options: { hide, show, remove, rename },
    at,
  }: RunnerInput<"open set">): Promise<Change> {
    const asked = [
      hide,
      show,
      remove,
      rename !== null,
      command !== null,
    ].filter(Boolean);
    if (asked.length !== 1) {
      throw mistyped(
        "Give a shell command, or one of --hide, --show, --rename and --remove.",
        HELP,
      );
    }
    const { items } = await at.host.openIn.list();
    if (command !== null) {
      return this.added({ items, name, command, id: at.mint() });
    }
    const { item, title } = await appNamed(at.host, name);
    if (remove) {
      if (item.kind !== "command") {
        throw mistyped(
          `${quoted(title)} is not a command of yours. Hide it with --hide.`,
          HELP,
        );
      }
      return {
        items: items.filter(({ id }) => id !== item.id),
        text: `Removed ${quoted(title)}. Undo: verdikt open set ${shellWord(title)} ${shellWord(item.command)}`,
      };
    }
    if (rename !== null) {
      return this.renamed({ items, item, name: rename });
    }
    if (item.kind === "command") {
      throw mistyped(
        `${quoted(title)} is a command of yours. Take it out with --remove.`,
        HELP,
      );
    }
    return {
      items: items.map((one) =>
        one.id === item.id && one.kind !== "command"
          ? { ...one, hidden: hide }
          : one,
      ),
      text: `${hide ? "Hid" : "Put back"} ${quoted(title)}. Undo: verdikt open set ${shellWord(title)} ${hide ? "--show" : "--hide"}`,
    };
  }

  private renamed({
    items,
    item,
    name,
  }: {
    items: readonly OpenInItem[];
    item: OpenInItem;
    name: string;
  }): Change {
    if (item.kind !== "command") {
      throw mistyped(
        `${quoted(item.name)} is not a command of yours: its name stays.`,
        HELP,
      );
    }
    if (items.some((one) => one.id !== item.id && one.name === name)) {
      throw mistyped(`${quoted(name)} is already in the list.`, HELP);
    }
    return {
      items: items.map((one) => (one.id === item.id ? { ...one, name } : one)),
      text: `Renamed ${quoted(item.name)} to ${quoted(name)}. Undo: verdikt open set ${shellWord(name)} --rename ${shellWord(item.name)}`,
    };
  }

  private added({
    items,
    name,
    command,
    id,
  }: {
    items: readonly OpenInItem[];
    name: string;
    command: string;
    id: string;
  }): Change {
    const known = items.find(
      (item) => item.kind === "command" && item.name === name,
    );
    const item = {
      id: known?.id ?? id,
      kind: "command" as const,
      name,
      command,
    };
    return {
      items:
        known === undefined
          ? [...items, item]
          : items.map((one) => (one.id === known.id ? item : one)),
      text: `Saved ${quoted(name)}. Try it: verdikt open task ${shellWord(name)}. Undo: verdikt open set ${shellWord(name)} ${known?.kind === "command" ? shellWord(known.command) : "--remove"}`,
    };
  }
}
