import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { storedKindOf } from "@repo/host/command/stored-kinds";

const HELP = "verdikt help storage undo";

export class StorageUndoRunner implements CommandRunner<"storage undo"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"storage undo">): Promise<CommandPlan> {
    const kind = storedKindOf(words.kind, HELP);
    const { id: orgId, title } = await at.names.organization(
      shared.organization,
    );
    const { kinds } = await at.host.insights.storage({ orgId, period: "30d" });
    const stored = kinds.find((one) => one.kind === kind);
    return {
      kind: "do",
      calls: [
        planned("insights.undoStoragePolicy", {
          input: { orgId, kind, revision: stored?.policy.revision ?? 0 },
          about: { title: `${kind} of ${title}` },
        }),
      ],
    };
  }
}
