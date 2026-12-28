import { settledOr } from "@repo/host/command/call-outcome";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { objectNamed } from "@repo/host/command/object-names";

export class SecretDeleteRunner implements CommandRunner<"secret delete"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"secret delete">): Promise<CommandPlan> {
    const { kept } = await at.host.flowSecret.list();
    const { id: name } = objectNamed(words.name, {
      kind: "secret",
      list: "verdikt secret list",
      objects: kept.map((secret) => ({ id: secret.name, title: secret.name })),
    });
    const used = kept.find((secret) => secret.name === name)?.usedBy ?? [];
    return {
      kind: "do",
      calls: [
        planned("flowSecret.delete", {
          input: { name },
          about: {
            title: name,
            detail: used.length === 0 ? null : `Used by ${used.join(", ")}.`,
          },
        }),
      ],
      after: settledOr("deleted", "Verdikt could not delete the secret."),
    };
  }
}
