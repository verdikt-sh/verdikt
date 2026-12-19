import { Injectable } from "@nestjs/common";
import type {
  FlowInput,
  InputValue,
  ItemValue,
  OutputDeclaration,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export const VALUE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export const ARGUMENTS_INPUT = "arguments";

export const MASK = "••••";

const REFERENCE = /\$\{\{\s*(?<expression>[^}]*?)\s*\}\}/gu;

const INPUT_EXPRESSION =
  /^inputs\.(?<name>[A-Za-z_][A-Za-z0-9_]*)(?<type>\.type)?$/u;

const OUTPUT_EXPRESSION =
  /^steps\.(?<step>[^.\s]+)\.(?<part>outputs|answer)\.(?<key>[A-Za-z_][A-Za-z0-9_]*)$/u;

const ROUND_EXPRESSION = "loop.round";

const ITEM_EXPRESSION = /^item(?:\.(?<field>[A-Za-z_][A-Za-z0-9_]*))?$/u;

const ITEM_LABEL_FIELD = "label";

export type OutputPart = "outputs" | "answer";

export type Reference =
  | { kind: "input"; name: string; part: "value" | "type" }
  | { kind: "output"; step: string; part: OutputPart; key: string }
  | { kind: "round" }
  | { kind: "item"; field: string | null };

export interface ReferringStep {
  id: string;
  args: string | null;
  foreach: string | null;
  outputs: readonly Pick<OutputDeclaration, "key" | "secret">[] | null;
  answers: readonly string[] | null;
}

export interface ReferenceProblem {
  step: number;
  reason: string;
}

export type OutputValues = Readonly<
  Record<string, { outputs: Readonly<Record<string, string>> }>
>;

export interface PlayedItem {
  step: string;
  value: ItemValue;
}

export interface ReferenceValues {
  inputs: readonly InputValue[];
  outputs: OutputValues;
  round: number;
  masked: boolean;
  item: PlayedItem | null;
}

export type ListValues = Omit<ReferenceValues, "masked" | "item">;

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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

  public stepsIn(text: string): string[] {
    return [
      ...new Set(
        this.referencesOf(text).flatMap(({ ref }) =>
          ref?.kind === "output" ? [ref.step] : [],
        ),
      ),
    ];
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
      for (const [text, inList] of [
        [step.foreach, true],
        [step.args, false],
      ] as const) {
        for (const { written, ref } of this.referencesOf(text ?? "")) {
          const reason = this.reasonOf(
            { written, ref },
            { index, names, steps, inList },
          );
          if (reason !== null) {
            return { step: index, reason };
          }
        }
      }
    }
    return null;
  }

  public listed(text: string, values: ListValues): ItemValue[] {
    const resolved = text.replace(REFERENCE, (written, expression: string) => {
      const ref = this.parsed(expression.trim());
      if (ref === null || ref.kind === "item") {
        return written;
      }
      if (ref.kind === "round") {
        return String(values.round);
      }
      if (ref.kind === "input") {
        const input = values.inputs.find((one) => one.name === ref.name);
        return ref.part === "type" ? (input?.type ?? "") : (input?.value ?? "");
      }
      return values.outputs[ref.step]?.outputs[ref.key] ?? "";
    });
    return this.itemsOf(resolved);
  }

  private itemText(item: ItemValue, field: string | null): string {
    if (field === null) {
      return typeof item === "string" ? item : JSON.stringify(item);
    }
    const value = typeof item === "string" ? null : (item[field] ?? null);
    if (value === null) {
      return "";
    }
    return typeof value === "string" ? value : JSON.stringify(value);
  }

  public labelOf(item: ItemValue): string {
    const label = this.itemText(item, ITEM_LABEL_FIELD);
    return label === "" ? this.itemText(item, null) : label;
  }

  private readsSecret(
    text: string,
    {
      inputs,
      steps,
    }: {
      inputs: readonly InputValue[];
      steps: readonly Pick<ReferringStep, "id" | "outputs">[];
    },
  ): boolean {
    return this.referencesOf(text).some(({ ref }) => {
      if (ref?.kind === "input") {
        return inputs.some((input) => input.name === ref.name && input.secret);
      }
      return (
        ref?.kind === "output" &&
        this.isSecretOutput({ step: ref.step, key: ref.key }, steps)
      );
    });
  }

  public isSecretOutput(
    { step, key }: { step: string; key: string },
    steps: readonly Pick<ReferringStep, "id" | "outputs">[],
  ): boolean {
    return steps.some(
      (one) =>
        one.id === step &&
        (one.outputs ?? []).some(
          (output) => output.key === key && output.secret,
        ),
    );
  }

  public listsSecret(
    stepId: string,
    snapshot: {
      inputs: readonly InputValue[];
      steps: readonly Pick<ReferringStep, "id" | "outputs" | "foreach">[];
    },
  ): boolean {
    const foreach =
      snapshot.steps.find((step) => step.id === stepId)?.foreach ?? null;
    return foreach !== null && this.readsSecret(foreach, snapshot);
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
      if (ref.kind === "item") {
        const key = ref.field === null ? "item" : `item.${ref.field}`;
        const step = values.item?.step ?? "";
        if (!data.some((one) => one.step === step && one.key === key)) {
          data.push({
            step,
            key,
            value:
              values.item === null
                ? ""
                : this.itemText(values.item.value, ref.field),
          });
        }
        return `[${key}]`;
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
      return `[steps.${ref.step}.${ref.part}.${ref.key}]`;
    });
    return { text: replaced, data };
  }

  public inlined(
    text: string,
    {
      values,
      secret,
    }: {
      values: Omit<ReferenceValues, "masked">;
      secret: (output: { step: string; key: string }) => boolean;
    },
  ): string {
    return text.replace(REFERENCE, (written, expression: string) => {
      const ref = this.parsed(expression.trim());
      if (ref === null) {
        return written;
      }
      if (ref.kind === "round") {
        return String(values.round);
      }
      if (ref.kind === "item") {
        return values.item === null
          ? ""
          : this.itemText(values.item.value, ref.field);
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
        return input.secret ? MASK : input.value;
      }
      return secret(ref)
        ? MASK
        : (values.outputs[ref.step]?.outputs[ref.key] ?? "");
    });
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

  private itemsOf(text: string): ItemValue[] {
    const listed = this.jsonList(text);
    if (listed !== null) {
      return listed.map((one): ItemValue => {
        if (typeof one === "string") {
          return one;
        }
        return isRecord(one) ? one : JSON.stringify(one);
      });
    }
    return text
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line !== "");
  }

  private jsonList(text: string): unknown[] | null {
    if (!text.trim().startsWith("[")) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  private parsed(expression: string): Reference | null {
    if (expression === ROUND_EXPRESSION) {
      return { kind: "round" };
    }
    const item = ITEM_EXPRESSION.exec(expression);
    if (item !== null) {
      return { kind: "item", field: item.groups?.field ?? null };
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
      return {
        kind: "output",
        step: output.step,
        part: output.part === "answer" ? "answer" : "outputs",
        key: output.key,
      };
    }
    return null;
  }

  private reasonOf(
    { written, ref }: { written: string; ref: Reference | null },
    {
      index,
      names,
      steps,
      inList,
    }: {
      index: number;
      names: ReadonlySet<string>;
      steps: readonly ReferringStep[];
      inList: boolean;
    },
  ): string | null {
    const at = `Step ${String(index + 1)} reads ${written}${inList ? " in its foreach:" : ""}`;
    if (ref === null) {
      return `${at}, which is not \${{ inputs.<name> }}, \${{ steps.<id>.outputs.<key> }}, \${{ steps.<id>.answer.<field> }}, \${{ item }} nor \${{ loop.round }}.`;
    }
    if (ref.kind === "round") {
      return null;
    }
    if (ref.kind === "item") {
      if (inList) {
        return `${at}, but the list does not read its own items.`;
      }
      return steps[index]?.foreach === null
        ? `${at}, but the step has no foreach: to take its items from.`
        : null;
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
    return this.readReason(ref, { at, read: steps[of] ?? null });
  }

  private readReason(
    ref: { step: string; part: OutputPart; key: string },
    { at, read }: { at: string; read: ReferringStep | null },
  ): string | null {
    const answers = read?.answers ?? null;
    if (ref.part === "answer") {
      if (answers === null) {
        return `${at}, but step "${ref.step}" is not an ask: step, so it has no answer.`;
      }
      return answers.includes(ref.key)
        ? null
        : `${at}, but the answer of step "${ref.step}" has no field "${ref.key}".`;
    }
    if (answers !== null) {
      return `${at}, but step "${ref.step}" is an ask: step: read its answer as \${{ steps.${ref.step}.answer.<field> }}.`;
    }
    const declared = read?.outputs ?? [];
    return declared.some((output) => output.key === ref.key)
      ? null
      : `${at}, but step "${ref.step}" declares no output "${ref.key}".`;
  }
}
