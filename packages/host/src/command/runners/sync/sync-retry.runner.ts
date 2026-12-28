import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import {
  refuseTooLarge,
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
      const change = await unsentChangeNamed(at, words.change);
      refuseTooLarge(change, "send again");
      const { id, orgId, title } = change;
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
    if (changes.length === 0) {
      return show({ asked: [] }, "Every change was sent, or is on its way.");
    }
    const sendable = changes.filter(({ item }) => item.tooLarge === null);
    const organizations = new Map(
      sendable.map(({ orgId, organization }) => [orgId, organization]),
    );
    if (organizations.size === 0) {
      return show(
        { asked: [] },
        "Nothing here can be sent again. See why: verdikt sync unsent",
      );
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
