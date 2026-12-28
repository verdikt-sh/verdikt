import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";

export class SyncNowRunner implements CommandRunner<"sync now"> {
  public async plan({
    shared,
    at,
  }: RunnerInput<"sync now">): Promise<CommandPlan> {
    const { connections } = await at.host.server.get();
    if (connections.length === 0) {
      return show(
        { asked: [] },
        "Connected to no organization: there is nothing to sync.",
      );
    }
    const named =
      shared.organization === null
        ? null
        : await at.names.organization(shared.organization);
    return {
      kind: "do",
      calls: [
        planned("sync.wake", {
          input: { orgId: named?.id ?? null },
          about: { title: named?.title ?? "every organization" },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: {
            asked:
              named === null
                ? connections.map(({ orgId }) => orgId)
                : [named.id],
          },
          text: "Asked for a sync. See how it goes: verdikt sync status",
        }),
    };
  }
}
