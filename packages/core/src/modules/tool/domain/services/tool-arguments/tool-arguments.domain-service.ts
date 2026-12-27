import { Injectable } from "@nestjs/common";
import { closestWord } from "@repo/core/libs/spelling/closest-word";
import type { ToolGiven } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolInput } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface ToolArguments {
  args: string[];
  problems: string[];
}

const NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/u;
const NULL_CHARACTER = "\0";
const ON = "true";
const OFF = "false";

function spokenList(words: readonly string[]): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} or ${words.at(-1) ?? ""}`;
}

@Injectable()
export class ToolArgumentsDomainService {
  public argumentsOf(
    inputs: readonly ToolInput[],
    given: ToolGiven,
  ): ToolArguments {
    return inputs.length === 0 ? this.listed(given) : this.named(inputs, given);
  }

  private listed({ values, arguments: args }: ToolGiven): ToolArguments {
    const [name] = Object.keys(values);
    if (name !== undefined) {
      return this.refused([
        `--${name} is not an option of this tool: it takes a list of arguments.`,
      ]);
    }
    return args.some((arg) => arg.includes(NULL_CHARACTER))
      ? this.refused(["An argument holds a null character."])
      : { args: [...args], problems: [] };
  }

  private named(
    inputs: readonly ToolInput[],
    { values, arguments: rest }: ToolGiven,
  ): ToolArguments {
    const names = inputs.map(({ name }) => name);
    const problems = Object.keys(values)
      .filter((name) => !names.includes(name))
      .map((name) => this.unknown(name, names));
    if (rest.length > 0) {
      problems.push(
        `This tool takes its values by name, such as --${names[0] ?? ""}.`,
      );
    }
    const args: string[] = [];
    for (const input of inputs) {
      const filled = this.filledIn(input, values);
      const problem = this.problemOf(input, filled);
      if (problem === null) {
        args.push(...filled.flatMap((value) => this.written(input, value)));
      } else {
        problems.push(problem);
      }
    }
    return problems.length === 0 ? { args, problems } : this.refused(problems);
  }

  private refused(problems: string[]): ToolArguments {
    return { args: [], problems };
  }

  private unknown(name: string, names: readonly string[]): string {
    const closest = closestWord(name, names);
    const hint = closest === null ? "" : ` Did you mean --${closest}?`;
    return `--${name} is not an option of this tool.${hint}`;
  }

  private filledIn(
    input: ToolInput,
    values: Readonly<Record<string, string[]>>,
  ): string[] {
    const written = Object.hasOwn(values, input.name)
      ? (values[input.name] ?? [])
      : [input.default ?? ""];
    return written.filter((value) => value !== "");
  }

  private problemOf(
    { name, required, many, ...input }: ToolInput,
    filled: readonly string[],
  ): string | null {
    if (filled.length === 0) {
      return required ? `--${name} is required.` : null;
    }
    if (filled.length > 1 && !many) {
      return `--${name} takes one value.`;
    }
    for (const value of filled) {
      const problem = this.mismatchOf(input, value);
      if (problem !== null) {
        return `--${name} ${problem}`;
      }
    }
    return null;
  }

  private mismatchOf(
    {
      type,
      options,
      min,
      max,
    }: Pick<ToolInput, "type" | "options" | "min" | "max">,
    value: string,
  ): string | null {
    if (value.includes(NULL_CHARACTER)) {
      return "holds a null character.";
    }
    if (type === "choice" && !options.includes(value)) {
      return `is ${spokenList(options)}, not ${value}.`;
    }
    if (type === "switch" && value !== ON && value !== OFF) {
      return `is true or false, not ${value}.`;
    }
    if (type !== "number") {
      return null;
    }
    if (!NUMBER.test(value)) {
      return `is a number, not ${value}.`;
    }
    if (min !== null && Number(value) < min) {
      return `is at least ${String(min)}.`;
    }
    return max !== null && Number(value) > max
      ? `is at most ${String(max)}.`
      : null;
  }

  private written({ name, type }: ToolInput, value: string): string[] {
    if (type === "switch") {
      return value === ON ? [`--${name}`] : [];
    }
    return value.startsWith("-")
      ? [`--${name}=${value}`]
      : [`--${name}`, value];
  }
}
