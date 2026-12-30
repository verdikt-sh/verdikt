import { doneText } from "@repo/host/command/command-output";
import {
  type CallAnswer,
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  type OutputAt,
  planned,
  type RunnerInput,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { FlowNames } from "@repo/host/command/flow-names";
import {
  EVERY_ORGANIZATION_SAID,
  secretSpaceAsked,
} from "@repo/host/command/secret-space";
import type { KeptSecret, SecretSet } from "@repo/sdk";

type FlowSecrets = OutputAt<"flowSecret.list">;

const NAME = /^[A-Z_][A-Z0-9_]*$/u;
const HELP = "verdikt help secret set";
const NAME_RULE =
  "The name of a secret holds capital letters, digits and _, and does not start with a digit.";

function refusalOf({ state, refusal }: SecretSet, shortest: number): string {
  if (refusal === "name") {
    return NAME_RULE;
  }
  if (refusal === "short") {
    return `A secret holds at least ${String(shortest)} characters, so it can be masked.`;
  }
  if (refusal === "flows") {
    return "One of these flows is not yours any more.";
  }
  if (state === "no-place") {
    return "Verdikt has nowhere to keep a secret on this device.";
  }
  return state === "unreadable"
    ? "Verdikt could not read the secrets it keeps, so it wrote nothing over them."
    : "Verdikt could not save the secret.";
}

export class SecretSetRunner implements CommandRunner<"secret set"> {
  public async plan({
    words,
    options,
    line,
    at,
  }: RunnerInput<"secret set">): Promise<CommandPlan> {
    const { name } = words;
    if (!NAME.test(name)) {
      throw mistyped(NAME_RULE, HELP);
    }
    if (options.stdin && at.actor.kind !== "person") {
      throw new CommandRefusal({
        code: "COMMAND.PERSON_TYPES_IT",
        message:
          "The user types the value of a secret themselves. Leave --stdin out.",
        help: `verdikt secret set ${name}`,
      });
    }
    if (options["every-flow"] && options.flow.length > 0) {
      throw mistyped("Say --flow or --every-flow, not both.", HELP);
    }
    const { from, said, undo } = await secretSpaceAsked(at, {
      asked: options.organization,
      help: HELP,
    });
    const known = await at.host.flowSecret.list({ from });
    const common = "common" in from;
    const kept =
      known.kept.find((one) => one.name === name && one.common === common) ??
      null;
    const wins =
      kept === null &&
      !common &&
      known.kept.some((one) => one.name === name && one.common)
        ? [
            `This task will use it instead of the one kept for ${EVERY_ORGANIZATION_SAID}.`,
          ]
        : [];
    const named = await this.flowsNamed(options.flow, { at, known });
    const flows =
      named.length > 0 || options["every-flow"]
        ? named
        : this.flowsKept(kept, known);
    const tools = this.toolsOf(options.tool, { kept, known });
    const mayUse = [
      flows.length === 0
        ? "Every flow may use it."
        : `Only these flows may use it: ${flows.join(", ")}.`,
      ...(tools.length === 0
        ? []
        : [`These tools may use it: ${tools.join(", ")}.`]),
    ].join(" ");
    const calls = [
      planned("flowSecret.set", {
        input: {
          from,
          name,
          value: "",
          flows: flows.length === 0 ? null : flows,
          tools,
        },
        about: {
          title: name,
          id: name,
          hidden: {
            field: "value",
            label: `Value of ${name}`,
            atLeast: known.shortest,
          },
          detail: [
            mayUse,
            ...(kept !== null
              ? ["It replaces the one kept under this name."]
              : wins),
          ].join(" "),
        },
      }),
    ];
    return {
      kind: "do",
      calls,
      after: (answers) => {
        const set = this.setIn(answers);
        if (set?.state !== "set") {
          throw new CommandRefusal({
            code: "COMMAND.SECRET_NOT_SET",
            message:
              set === null
                ? "The secret was not set."
                : refusalOf(set, known.shortest),
            help:
              set?.state === "no-place" && known.fileOffered
                ? "verdikt secret keep-in-file"
                : "verdikt secret list",
          });
        }
        return Promise.resolve({
          data: {
            name,
            state: set.state,
            flows: flows.length === 0 ? null : flows,
            tools,
          },
          text: [
            kept === null
              ? `${doneText(line.entry, calls)}${undo}`
              : `Replaced the value of ${quoted(name)}.`,
            mayUse,
            ...wins,
            ...(said === null ? [] : [said]),
          ].join("\n"),
        });
      },
    };
  }

  private toolsOf(
    words: readonly string[],
    { kept, known }: { kept: KeptSecret | null; known: FlowSecrets },
  ): string[] {
    const unknown = words.find((word) => !known.tools.includes(word));
    if (unknown !== undefined) {
      throw mistyped(
        `No tool is named "${unknown}". See: verdikt tool list`,
        HELP,
      );
    }
    return [...new Set([...(kept?.tools ?? []), ...words])];
  }

  private flowsKept(
    kept: KeptSecret | null,
    { flows: known }: FlowSecrets,
  ): string[] {
    const allowed = kept?.flows ?? null;
    if (allowed === null) {
      return [];
    }
    const still = allowed.filter((flow) => known.includes(flow));
    if (still.length === 0) {
      throw mistyped(
        "The flows this secret was kept for are gone. Say which may use it with --flow, or --every-flow.",
        HELP,
      );
    }
    return still;
  }

  private flowsNamed(
    words: readonly string[],
    { at, known }: { at: RunnerPlace; known: FlowSecrets },
  ): Promise<string[]> {
    return Promise.all(
      words.map(async (word) => {
        const name = word.replace(/^\//u, "");
        return known.flows.includes(name)
          ? name
          : (await new FlowNames(at).find(name)).entry.name;
      }),
    );
  }

  private setIn(answers: readonly CallAnswer[]): SecretSet | null {
    return (
      answers.flatMap((answer) =>
        isAnswerOf("flowSecret.set", answer) ? [answer.output] : [],
      )[0] ?? null
    );
  }
}
