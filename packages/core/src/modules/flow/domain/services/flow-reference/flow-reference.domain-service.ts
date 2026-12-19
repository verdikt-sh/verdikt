import { Injectable } from "@nestjs/common";
import type {
  FlowInput,
  InputValue,
  OutputDeclaration,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export const VALUE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export const ARGUMENTS_INPUT = "arguments";

export const MASK = "••••";

const REFERENCE = /\$\{\{\s*(?<expression>[^}]*?)\s*\}\}/gu;

const INPUT_EXPRESSION =
  /^inputs\.(?<name>[A-Za-z_][A-Za-z0-9_]*)(?<type>\.type)?$/u;

const OUTPUT_EXPRESSION =
  /^steps\.(?<step>[^.\s]+)\.outputs\.(?<key>[A-Za-z_][A-Za-z0-9_]*)$/u;

const ROUND_EXPRESSION = "loop.round";

export type Reference =
  | { kind: "input"; name: string; part: "value" | "type" }
  | { kind: "output"; step: string; key: string }
  | { kind: "round" };

export interface ReferringStep {
  id: string;
  args: string | null;
  outputs: readonly OutputDeclaration[] | null;
}

export interface ReferenceProblem {
  step: number;
  reason: string;
}

export type OutputValues = Readonly<
  Record<string, { outputs: Readonly<Record<string, string>> }>
>;

export interface ReferenceValues {
  inputs: readonly InputValue[];
  outputs: OutputValues;
  round: number;
  masked: boolean;
}

export interface OutputData {
  step: string;
  key: string;
  value: string;
}

export interface Substituted {
  text: string;
  data: OutputData[];
}

const DATA_CLOSE = /<\/output/giu;

@Injectable()
export class FlowReferenceDomainService {
  public referencesOf(
    text: string,
  ): { written: string; ref: Reference | null }[] {
    return [...text.matchAll(REFERENCE)].map((match) => ({
      written: match[0],
      ref: this.parsed(match.groups?.expression ?? ""),
    }));
  }

  public problem({
    inputs,
    steps,
  }: {
    inputs: readonly FlowInput[];
    steps: readonly ReferringStep[];
  }): ReferenceProblem | null {
    const names = new Set(inputs.map((input) => input.name));
    for (const [index, step] of steps.entries()) {
      for (const { written, ref } of this.referencesOf(step.args ?? "")) {
        const reason = this.reasonOf(
          { written, ref },
          {
            index,
            names,
            steps,
          },
        );
        if (reason !== null) {
          return { step: index, reason };
        }
      }
    }
    return null;
  }

  public substituted(text: string, values: ReferenceValues): Substituted {
    const data: OutputData[] = [];
    const replaced = text.replace(REFERENCE, (written, expression: string) => {
      const ref = this.parsed(expression.trim());
      if (ref === null) {
        return written;
      }
      if (ref.kind === "round") {
        return String(values.round);
      }
      if (ref.kind === "input") {
        const input =
          values.inputs.find((one) => one.name === ref.name) ?? null;
        if (input === null) {
          return "";
        }
        if (ref.part === "type") {
          return input.type;
        }
        return input.secret && values.masked ? MASK : input.value;
      }
      const value = values.outputs[ref.step]?.outputs[ref.key] ?? "";
      if (!data.some((one) => one.step === ref.step && one.key === ref.key)) {
        data.push({ step: ref.step, key: ref.key, value });
      }
      return `[steps.${ref.step}.outputs.${ref.key}]`;
    });
    return { text: replaced, data };
  }

  public dataBlock(
    data: readonly OutputData[],
    secret: (one: OutputData) => boolean,
  ): string {
    return data
      .map((one) => {
        const value = secret(one)
          ? MASK
          : one.value.replace(DATA_CLOSE, "<\\/output");
        return `<output step="${one.step}" key="${one.key}">\n${value}\n</output>`;
      })
      .join("\n");
  }

  private parsed(expression: string): Reference | null {
    if (expression === ROUND_EXPRESSION) {
      return { kind: "round" };
    }
    const input = INPUT_EXPRESSION.exec(expression)?.groups;
    if (input?.name !== undefined) {
      return {
        kind: "input",
        name: input.name,
        part: input.type === undefined ? "value" : "type",
      };
    }
    const output = OUTPUT_EXPRESSION.exec(expression)?.groups;
    if (output?.step !== undefined && output.key !== undefined) {
      return { kind: "output", step: output.step, key: output.key };
    }
    return null;
  }

  private reasonOf(
    { written, ref }: { written: string; ref: Reference | null },
    {
      index,
      names,
      steps,
    }: {
      index: number;
      names: ReadonlySet<string>;
      steps: readonly ReferringStep[];
    },
  ): string | null {
    const at = `Step ${String(index + 1)} reads ${written}`;
    if (ref === null) {
      return `${at}, which is not \${{ inputs.<name> }}, \${{ steps.<id>.outputs.<key> }} nor \${{ loop.round }}.`;
    }
    if (ref.kind === "round") {
      return null;
    }
    if (ref.kind === "input") {
      return names.has(ref.name)
        ? null
        : `${at}, but the flow has no input "${ref.name}".`;
    }
    const of = steps.findIndex((step) => step.id === ref.step);
    if (of === -1) {
      return `${at}, but the flow has no step "${ref.step}".`;
    }
    if (of >= index) {
      return `${at}, but step "${ref.step}" runs ${of === index ? "as" : "after"} this one.`;
    }
    const declared = steps[of]?.outputs ?? [];
    return declared.some((output) => output.key === ref.key)
      ? null
      : `${at}, but step "${ref.step}" declares no output "${ref.key}".`;
  }
}
