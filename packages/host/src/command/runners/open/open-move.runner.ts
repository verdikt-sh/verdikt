import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { appNamed } from "@repo/host/command/open-in-names";
import type { OpenInItem } from "@repo/sdk";

function placed(
  items: readonly OpenInItem[],
  { moved, before }: { moved: OpenInItem; before: OpenInItem | null },
): OpenInItem[] {
  const others = items.filter(({ id }) => id !== moved.id);
  const at =
    before === null
      ? others.length
      : others.findIndex(({ id }) => id === before.id);
  return at === -1 ? [...items] : others.toSpliced(at, 0, moved);
}

export class OpenMoveRunner implements CommandRunner<"open move"> {
  public async plan({
    words,
    options,
    at: { host },
  }: RunnerInput<"open move">): Promise<CommandPlan> {
    const [{ items }, { item: moved, title }, next] = await Promise.all([
      host.openIn.list(),
      appNamed(host, words.app),
      options.before === null ? null : appNamed(host, options.before),
    ]);
    const follower = items[items.findIndex(({ id }) => id === moved.id) + 1];
    const undo = `verdikt open move ${shellWord(title)}${follower === undefined ? "" : ` --before ${shellWord(follower.name)}`}`;
    return {
      kind: "do",
      calls: [
        planned("openIn.save", {
          input: {
            items: placed(items, { moved, before: next?.item ?? null }),
          },
          about: { title },
        }),
      ],
      after: async () => ({
        data: await host.openIn.list(),
        text: `Moved ${quoted(title)} ${next === null ? "to the end" : `before ${quoted(next.title)}`}. Undo: ${undo}`,
      }),
    };
  }
}
