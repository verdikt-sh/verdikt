import { doneText } from "@repo/host/command/command-output";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";

export class OrganizationConnectRunner implements CommandRunner<"organization connect"> {
  public plan({
    words,
    line,
    at,
  }: RunnerInput<"organization connect">): Promise<CommandPlan> {
    const input = { server: words.address, email: words.email, password: "" };
    return Promise.resolve({
      kind: "do",
      calls: [
        planned("server.connect", {
          input,
          about: {
            title: words.address,
            detail: `With the account ${words.email}.`,
            hidden: { field: "password", label: "Password", atLeast: 1 },
          },
        }),
      ],
      after: async (answers) => {
        const [connected] = answers.flatMap((answer) =>
          isAnswerOf("server.connect", answer) ? [answer.output] : [],
        );
        if (connected === undefined) {
          return null;
        }
        const { connections } = await at.host.server.get();
        const found = connections.find(
          ({ orgId }) => orgId === connected.orgId,
        );
        const told = planned("server.connect", {
          input,
          about: {
            title: found?.organisation.name ?? words.address,
            id: connected.orgId,
          },
        });
        return { data: found ?? connected, text: doneText(line.entry, [told]) };
      },
    });
  }
}
