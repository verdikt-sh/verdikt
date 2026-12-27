import { Injectable } from "@nestjs/common";
import { closestWord } from "@repo/core/libs/spelling/closest-word";
import { ToolInputValueVO } from "@repo/core/libs/value-objects/tool-input-value.vo";
import type { ToolGiven } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolInput } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface ToolArguments {
  args: string[];
  problems: string[];
}

export interface ArgumentsInput extends ToolGiven {
  shown?: ToolGiven | undefined;
}

export interface EffectiveValues {
  given: ToolGiven;
  defaults: string[];
}

const NULL_CHARACTER = "\0";
const ON = "true";

function spokenList(words: readonly string[]): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} or ${words.at(-1) ?? ""}`;
}

@Injectable()
export class ToolArgumentsDomainService {
  public argumentsOf(
    inputs: readonly ToolInput[],
    { shown, ...given }: ArgumentsInput,
  ): ToolArguments {
    return inputs.length === 0
      ? this.listed(given)
      : this.named(inputs, { given, shown: shown ?? given });
  }

  public effectiveOf(
    inputs: readonly ToolInput[],
    given: ToolGiven,
  ): EffectiveValues {
    if (inputs.length === 0) {
      return { given, defaults: [] };
    }
    const filled = inputs
      .map((input) => ({
        name: input.name,
        values: this.filledIn(input, given.values),
      }))
      .filter(({ values }) => values.length > 0);
    return {
      given: {
        ...given,
        values: Object.fromEntries(
          filled.map(({ name, values }) => [name, values]),
        ),
      },
      defaults: filled
        .map(({ name }) => name)
        .filter((name) => !Object.hasOwn(given.values, name)),
    };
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
    {
      given: { values, arguments: rest },
      shown,
    }: { given: ToolGiven; shown: ToolGiven },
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
      const problem = this.problemOf(input, {
        filled,
        shown: this.filledIn(input, shown.values),
      });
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
    { filled, shown }: { filled: readonly string[]; shown: readonly string[] },
  ): string | null {
    if (filled.length === 0) {
      return required ? `--${name} is required.` : null;
    }
    if (filled.length > 1 && !many) {
      return `--${name} takes one value.`;
    }
    for (const [index, value] of filled.entries()) {
      const problem = this.mismatchOf(input, {
        value,
        shown: shown[index] ?? value,
      });
      if (problem !== null) {
        return `--${name} ${problem}`;
      }
    }
    return null;
  }

  private mismatchOf(
    input: Pick<ToolInput, "type" | "options" | "min" | "max">,
    { value, shown }: { value: string; shown: string },
  ): string | null {
    if (value.includes(NULL_CHARACTER)) {
      return "holds a null character.";
    }
    const mismatch = new ToolInputValueVO({ input, written: value }).mismatch();
    if (mismatch === null) {
      return null;
    }
    const { options, min, max } = input;
    if (mismatch === "out-of-range") {
      return min !== null && Number(value) < min
        ? `is at least ${String(min)}.`
        : `is at most ${String(max)}.`;
    }
    const expected = {
      "not-an-option": spokenList(options),
      "not-a-switch": "true or false",
      "not-a-number": "a number",
    }[mismatch];
    return `is ${expected}, not ${shown}.`;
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
