import { bytesOf, bytesText } from "@repo/host/command/amounts";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";

const HELP = "verdikt help storage limit";
const NONE = "none";

export class StorageLimitRunner implements CommandRunner<"storage limit"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"storage limit">): Promise<CommandPlan> {
    const maxBytes = words.size === NONE ? null : bytesOf(words.size, HELP);
    const { id: orgId, title } = await at.names.organization(
      shared.organization,
    );
    const { insights } = at.host;
    const [{ limit }, { bytes, effectiveAt }] = await Promise.all([
      insights.storage({ orgId, period: "30d" }),
      insights.previewStorageLimit({ orgId, maxBytes }),
    ]);
    const erases =
      bytes === 0
        ? ""
        : ` It erases ${bytesText(bytes)}${effectiveAt === null ? "" : ` on ${effectiveAt}`}.`;
    return {
      kind: "do",
      calls: [
        planned("insights.setStorageLimit", {
          input: { orgId, maxBytes, revision: limit?.revision ?? 0 },
          about: {
            title,
            detail:
              maxBytes === null
                ? "Nothing limits what it keeps in all."
                : `It keeps ${bytesText(maxBytes)} at most. Past it, the server erases the oldest of what may be erased.${erases}`,
          },
        }),
      ],
    };
  }
}
