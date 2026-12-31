import { Injectable } from "@nestjs/common";
import type {
  FlowInput,
  InputType,
  InputValue,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { OutsideValues } from "@repo/core/modules/flow/domain/flow/outside-values.types";
import type { SkillPick } from "@repo/core/modules/flow/domain/skill-pick/skill-pick.types";
import { SkillPickVO } from "@repo/core/modules/flow/domain/skill-pick/skill-pick.vo";

const WEB_ADDRESS = /^https?:\/\/\S+$/iu;
const NUMBER = /^-?\d+(?:\.\d+)?$/u;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const SWITCHES: Readonly<Record<string, string>> = {
  true: "true",
  yes: "true",
  on: "true",
  false: "false",
  no: "false",
  off: "false",
};

export type InputBinding =
  | { kind: "bound"; values: InputValue[]; argumentSecret: boolean }
  | { kind: "refused"; reason: string };

export interface InputSources {
  flow: string;
  argument: string;
  argumentSecret: boolean;
  filled: Readonly<Record<string, string>> | null;
}

export interface OutsideSourcesOfInputs extends Pick<
  InputSources,
  "argument" | "filled"
> {
  outside: OutsideValues | null;
}

export interface InputFault {
  name: string;
  label: string | null;
  kind: "missing" | "invalid" | "unknown";
}

function oneLine(value: string): boolean {
  return !value.includes("\n");
}

@Injectable()
export class FlowInputDomainService {
  public bound(
    inputs: readonly FlowInput[],
    { flow, argument, argumentSecret, filled }: InputSources,
  ): InputBinding {
    if (filled !== null) {
      if (argument !== "") {
        return {
          kind: "refused",
          reason: `/${flow} takes its inputs by name or after its token, not both.`,
        };
      }
      const unknown =
        Object.keys(filled).find(
          (name) => !inputs.some((input) => input.name === name),
        ) ?? null;
      if (unknown !== null) {
        return {
          kind: "refused",
          reason: this.unknownReason(flow, unknown),
        };
      }
    }
    const secret =
      argument !== "" && (argumentSecret || inputs.at(0)?.secret === true);
    const values: InputValue[] = [];
    for (const [index, declared] of inputs.entries()) {
      const fromArgument = index === 0 && filled === null && argument !== "";
      const input =
        fromArgument && secret ? { ...declared, secret: true } : declared;
      const given = this.givenOf(input, { index, argument, filled });
      if (given === null || given === "") {
        if (input.required) {
          return {
            kind: "refused",
            reason: this.missingReason(input, { flow, index, filled }),
          };
        }
        continue;
      }
      const value = this.recognised(input, given);
      if (value === null) {
        return {
          kind: "refused",
          reason: `/${flow} takes ${input.types.join(" or ")} for ${input.name}, and ${input.secret ? "what you typed" : `"${given}"`} is not one.`,
        };
      }
      values.push(value);
    }
    return { kind: "bound", values, argumentSecret: secret };
  }

  public outsideIn(
    inputs: readonly FlowInput[],
    { argument, filled, outside }: OutsideSourcesOfInputs,
  ): OutsideValues | null {
    if (outside === null) {
      return null;
    }
    const first = inputs.at(0)?.name ?? null;
    const named = inputs
      .map(({ name }) => name)
      .filter((name) => outside.inputs.includes(name));
    if (filled !== null || argument === "") {
      return named.length === 0 ? null : { inputs: named, launchText: false };
    }
    const launchText =
      outside.launchText || (first !== null && named.includes(first));
    const marked =
      launchText && first !== null ? [...new Set([first, ...named])] : named;
    return launchText || marked.length > 0
      ? { inputs: marked, launchText }
      : null;
  }

  public outsideRefusal(
    inputs: readonly FlowInput[],
    { flow, ...given }: OutsideSourcesOfInputs & { flow: string },
  ): string | null {
    const unknown =
      given.outside?.inputs.find(
        (name) => !inputs.some((input) => input.name === name),
      ) ?? null;
    if (unknown !== null) {
      return this.unknownReason(flow, unknown);
    }
    const marked = this.outsideIn(inputs, given)?.inputs ?? [];
    const skill =
      inputs.find(
        ({ name, types }) => marked.includes(name) && types.includes("skill"),
      ) ?? null;
    return skill === null
      ? null
      : `/${flow} runs the skill its ${skill.label ?? skill.name} names, so a value from outside cannot fill it.`;
  }

  private unknownReason(flow: string, name: string): string {
    return `/${flow} has no input named ${name}.`;
  }

  public faultsOf(
    inputs: readonly FlowInput[],
    filled: Readonly<Record<string, string>>,
  ): InputFault[] {
    const unknown = Object.keys(filled)
      .filter((name) => !inputs.some((input) => input.name === name))
      .map((name): InputFault => ({ name, label: null, kind: "unknown" }));
    const declared = inputs.flatMap((input, index): InputFault[] => {
      const { name, label } = input;
      const given = this.givenOf(input, { index, argument: "", filled });
      if (given === null || given === "") {
        return input.required ? [{ name, label, kind: "missing" }] : [];
      }
      return this.recognised(input, given) === null
        ? [{ name, label, kind: "invalid" }]
        : [];
    });
    return [...unknown, ...declared];
  }

  public takes(input: FlowInput, value: string): boolean {
    return this.recognised(input, value) !== null;
  }

  public skillPicksOf(
    inputs: readonly FlowInput[],
    { argument, filled }: Pick<InputSources, "argument" | "filled">,
  ): SkillPick[] {
    return inputs.flatMap((input, index) => {
      if (!input.types.includes("skill")) {
        return [];
      }
      const text = this.givenOf(input, { index, argument, filled }) ?? "";
      const picked = new SkillPickVO({ text }).picked();
      return picked === null ? [] : [{ input: input.name, ...picked }];
    });
  }

  public titleOf(
    { flow, argument }: { flow: string; argument: string },
    values: readonly InputValue[] | null,
  ): string {
    if (values === null) {
      return argument === "" ? `/${flow}` : argument;
    }
    const first = values.find(({ type }) => type !== "list") ?? null;
    return first === null || first.secret
      ? `/${flow}`
      : `/${flow} ${first.value}`;
  }

  private givenOf(
    input: FlowInput,
    {
      index,
      argument,
      filled,
    }: {
      index: number;
      argument: string;
      filled: Readonly<Record<string, string>> | null;
    },
  ): string | null {
    if (filled !== null) {
      const typed = filled[input.name]?.trim() ?? "";
      return typed === "" ? input.default : typed;
    }
    return index === 0 && argument !== "" ? argument : input.default;
  }

  private missingReason(
    input: FlowInput,
    {
      flow,
      index,
      filled,
    }: {
      flow: string;
      index: number;
      filled: Readonly<Record<string, string>> | null;
    },
  ): string {
    if (filled !== null) {
      return `/${flow} needs its ${input.label ?? input.name}.`;
    }
    return index === 0
      ? `/${flow} needs its ${input.name}: type it after /${flow}.`
      : `/${flow} needs its ${input.name}, and it has no default.`;
  }

  private recognised(input: FlowInput, given: string): InputValue | null {
    const text = given.trim();
    for (const type of input.types) {
      const value = this.valueOf(type, { input, text });
      if (value !== null) {
        return { name: input.name, value, type, secret: input.secret };
      }
    }
    return null;
  }

  private valueOf(
    type: InputType,
    { input, text }: { input: FlowInput; text: string },
  ): string | null {
    const line = oneLine(text) ? text : null;
    const read: Record<InputType, () => string | null> = {
      url: () => (WEB_ADDRESS.test(text) && URL.canParse(text) ? text : null),
      number: () => this.numberOf(input, text),
      switch: () => SWITCHES[text.toLowerCase()] ?? null,
      date: () =>
        DAY.test(text) && !Number.isNaN(Date.parse(text)) ? text : null,
      choice: () => this.choiceOf(input, text),
      prompt: () => text,
      list: () => text,
      text: () => line,
      path: () => line,
      member: () => line,
      model: () => line,
      file: () => line,
      branch: () => line,
      skill: () => new SkillPickVO({ text }).picked()?.skill ?? null,
    };
    return read[type]();
  }

  private numberOf(input: FlowInput, text: string): string | null {
    if (!NUMBER.test(text)) {
      return null;
    }
    const number = Number(text);
    const low = input.min === null || number >= input.min;
    const high = input.max === null || number <= input.max;
    return low && high ? text : null;
  }

  private choiceOf(input: FlowInput, text: string): string | null {
    const picked = input.many
      ? text.split(",").map((one) => one.trim())
      : [text];
    return picked.every((one) => input.options.includes(one))
      ? picked.join(",")
      : null;
  }
}
