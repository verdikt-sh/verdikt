import { bytesText } from "@repo/host/command/amounts";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { type FreeUpGroup, freeUpGroupSchema } from "@repo/sdk";

const HELP = "verdikt help storage free";

function groupOf(word: string): FreeUpGroup {
  const { data = null } = freeUpGroupSchema.safeParse(word);
  if (data === null) {
    throw mistyped(
      `The groups are: ${freeUpGroupSchema.options.join(", ")}.`,
      HELP,
    );
  }
  return data;
}

export class StorageFreeRunner implements CommandRunner<"storage free"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"storage free">): Promise<CommandPlan> {
    const asked = [...new Set(words.group.map(groupOf))];
    const { groups } = await at.host.deviceStorage.freeUpGroups();
    const bytes = groups
      .filter(({ id }) => asked.includes(id))
      .reduce((sum, group) => sum + group.bytes, 0);
    const frees = `It frees ${bytesText(bytes)}.`;
    return {
      kind: "do",
      preview: `${frees} Nothing was done.`,
      calls: [
        planned("deviceStorage.freeUp", {
          input: { groups: asked },
          about: { title: asked.join(", "), detail: frees },
        }),
      ],
    };
  }
}
