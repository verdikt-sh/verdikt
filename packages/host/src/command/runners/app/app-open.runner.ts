import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";

const OPEN = "Verdikt is open.";

export class AppOpenRunner implements CommandRunner<"app open"> {
  public plan({
    at: { actor },
  }: RunnerInput<"app open">): Promise<CommandPlan> {
    const data = { open: true };
    if (actor.kind !== "person") {
      return Promise.resolve(show(data, OPEN));
    }
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("host.appOpen", {
          input: { kind: "show", link: null },
          about: { title: null },
        }),
      ],
      after: () => Promise.resolve({ data, text: OPEN }),
    });
  }
}
