import { settledOr } from "@repo/host/command/call-outcome";
import { doneText } from "@repo/host/command/command-output";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { objectNamed } from "@repo/host/command/object-names";
import { secretSpaceAsked } from "@repo/host/command/secret-space";

export class SecretDeleteRunner implements CommandRunner<"secret delete"> {
  public async plan({
    words,
    options,
    line,
    at,
  }: RunnerInput<"secret delete">): Promise<CommandPlan> {
    const { from, said } = await secretSpaceAsked(at, {
      asked: options.organization,
      help: "verdikt help secret delete",
    });
    const common = "common" in from;
    const kept = (await at.host.flowSecret.list({ from })).kept.filter(
      (secret) => secret.common === common,
    );
    const { id: name } = objectNamed(words.name, {
      kind: "secret",
      list: "verdikt secret list",
      objects: kept.map((secret) => ({ id: secret.name, title: secret.name })),
    });
    const used = kept.find((secret) => secret.name === name)?.usedBy ?? [];
    const calls = [
      planned("flowSecret.delete", {
        input: { from, name },
        about: {
          title: name,
          detail: used.length === 0 ? null : `Used by ${used.join(", ")}.`,
        },
      }),
    ];
    const settled = settledOr(
      "deleted",
      "Verdikt could not delete the secret.",
    );
    return {
      kind: "do",
      calls,
      after: async (answers) => {
        await settled(answers);
        return said === null
          ? null
          : {
              data: answers[0]?.output ?? null,
              text: `${doneText(line.entry, calls)}\n${said}`,
            };
      },
    };
  }
}
