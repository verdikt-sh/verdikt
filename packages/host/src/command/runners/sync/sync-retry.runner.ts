import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import {
  unsentChangeNamed,
  unsentChangesOf,
} from "@repo/host/command/unsent-changes";

export class SyncRetryRunner implements CommandRunner<"sync retry"> {
  public async plan({
    words,
    shared,
    at,
  }: RunnerInput<"sync retry">): Promise<CommandPlan> {
    if (words.change !== null) {
      const { id, orgId, title } = await unsentChangeNamed(at, words.change);
      return {
        kind: "do",
        calls: [
          planned("sync.retryUnsent", {
            input: { orgId, ids: [id] },
            about: { title },
          }),
        ],
      };
    }
    const changes = await unsentChangesOf(at, shared.organization);
    const organizations = new Map(
      changes.map(({ orgId, organization }) => [orgId, organization]),
    );
    if (organizations.size === 0) {
      return show({ asked: [] }, "Every change was sent, or is on its way.");
    }
    return {
      kind: "do",
      calls: [...organizations].map(([orgId, title]) =>
        planned("sync.retryUnsent", {
          input: { orgId, ids: null },
          about: { title },
        }),
      ),
    };
  }
}
