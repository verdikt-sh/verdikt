import { Injectable } from "@nestjs/common";
import type {
  FlowInput,
  InputValue,
  ItemValue,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { VariantValues } from "@repo/core/modules/flow/domain/flow/variant.types";
import { ItemListVO } from "@repo/core/modules/flow/domain/item-list/item-list.vo";
import type {
  OutputPart,
  VariantPart,
  Reference,
  ReferringStep,
  ReferenceProblem,
  ReferenceValues,
  StepArgument,
  SecretSources,
  ArgumentSource,
  InputSource,
  ShownInput,
  ListValues,
  OutputData,
  Substituted,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.types";

export const VALUE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export const ARGUMENTS_INPUT = "arguments";

export const MASK = "••••";

export const REFERENCE = /\$\{\{\s*(?<expression>[^}]*?)\s*\}\}/gu;

const INPUT_EXPRESSION =
  /^inputs\.(?<name>[A-Za-z_][A-Za-z0-9_]*)(?<type>\.type)?$/u;

const OUTPUT_EXPRESSION =
  /^steps\.(?<step>[^.\s]+)\.(?<part>outputs|answer)\.(?<key>[A-Za-z_][A-Za-z0-9_]*)$/u;

const VARIANT_EXPRESSION = /^steps\.(?<step>[^.\s]+)\.(?<part>dir|variants)$/u;

const ROUND_EXPRESSION = "loop.round";

const ITEM_EXPRESSION = /^item(?:\.(?<field>[A-Za-z_][A-Za-z0-9_]*))?$/u;

const ITEM_LABEL_FIELD = "label";

const DATA_SHOWN = "…";

const DATA_CLOSE = /<\/output/giu;

function added(data: OutputData[], one: OutputData): void {
  if (!data.some((known) => known.step === one.step && known.key === one.key)) {
    data.push(one);
  }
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
            return { step: index, written, reason };
          }
        }
      }
    }
    return null;
  }

  public listed(text: string, values: ListValues): ItemValue[] {
    return new ItemListVO({ text })
      .filledWith((written) => this.listTextOf(written, values))
      .items();
  }

  private listTextOf(text: string, values: ListValues): string {
    return text.replace(REFERENCE, (written, expression: string) => {
      const ref = this.parsed(expression.trim());
      if (ref === null || ref.kind === "item" || ref.kind === "variant") {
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
      steps: readonly SnapshotStep[];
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
    steps: readonly SnapshotStep[],
  ): boolean {
    const declaresSecret = (one: Pick<ReferringStep, "outputs">) =>
      (one.outputs ?? []).some((output) => output.key === key && output.secret);
    return steps.some(
      (one) =>
        one.id === step &&
        (declaresSecret(one) ||
          (one.kind === "flow" && one.flow.steps.some(declaresSecret))),
    );
  }

  public secretOf(
    stepId: string,
    snapshot: SecretSources,
  ): (one: { step: string; key: string }) => boolean {
    const listsSecret = this.listsSecret(stepId, snapshot);
    return (one) =>
      one.step === stepId
        ? listsSecret
        : this.isSecretOutput(one, snapshot.steps);
  }

  public shownArgument({ argument, argumentSecret }: ArgumentSource): string {
    return argumentSecret ? MASK : argument;
  }

  public shownInputs(snapshot: InputSource): ShownInput[] {
    const given =
      snapshot.inputs.length === 0
        ? [{ name: "arguments", value: this.shownArgument(snapshot) }]
        : snapshot.inputs.map(({ name, value, secret }) => ({
            name,
            value: secret && value !== "" ? MASK : value,
          }));
    return given.filter(({ value }) => value !== "");
  }

  public argumentOf(
    { stepId, text }: { stepId: string; text: string },
    {
      snapshot,
      values,
    }: {
      snapshot: SecretSources;
      values: Omit<ReferenceValues, "masked" | "inputs">;
    },
  ): StepArgument {
    const readsItem = this.referencesOf(text).some(
      ({ ref }) => ref?.kind === "item",
    );
    return {
      given: this.inlined(text, {
        values: {
          ...values,
          inputs: snapshot.inputs.map((input) => ({ ...input, secret: false })),
        },
        secret: () => false,
      }),
      secret:
        this.readsSecret(text, snapshot) ||
        (readsItem &&
          values.item !== null &&
          this.listsSecret(stepId, snapshot)),
    };
  }

  public listsSecret(stepId: string, snapshot: SecretSources): boolean {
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
      if (ref.kind === "variant") {
        const shown = this.variantText(ref, values.variants);
        if (ref.part === "dir") {
          return shown;
        }
        added(data, { step: ref.step, key: ref.part, value: shown });
        return `[steps.${ref.step}.${ref.part}]`;
      }
      if (ref.kind === "item") {
        const key = ref.field === null ? "item" : `item.${ref.field}`;
        const step = values.item?.step ?? "";
        added(data, {
          step,
          key,
          value:
            values.item === null
              ? ""
              : this.itemText(values.item.value, ref.field),
        });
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
      added(data, { step: ref.step, key: ref.key, value });
      return `[steps.${ref.step}.${ref.part}.${ref.key}]`;
    });
    return { text: replaced, data };
  }

  public withoutData(text: string): string {
    return text.replace(REFERENCE, (written, expression: string) => {
      const ref = this.parsed(expression.trim());
      const isData =
        ref?.kind === "output" ||
        ref?.kind === "item" ||
        (ref?.kind === "variant" && ref.part === "variants");
      return isData ? DATA_SHOWN : written;
    });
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
      if (ref.kind === "variant") {
        return this.variantText(ref, values.variants);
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

  private variantText(
    { step, part }: { step: string; part: VariantPart },
    variants: VariantValues,
  ): string {
    const played = variants[step] ?? null;
    if (played === null) {
      return "";
    }
    return part === "dir" ? played.dir : JSON.stringify(played.variants);
  }

  public itemsOf(text: string): ItemValue[] {
    return new ItemListVO({ text }).items();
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
    const variant = VARIANT_EXPRESSION.exec(expression)?.groups;
    if (variant?.step !== undefined) {
      return {
        kind: "variant",
        step: variant.step,
        part: variant.part === "dir" ? "dir" : "variants",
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
      return `${at}, which is not \${{ inputs.<name> }}, \${{ steps.<id>.outputs.<key> }}, \${{ steps.<id>.answer.<field> }}, \${{ steps.<id>.dir }}, \${{ steps.<id>.variants }}, \${{ item }} nor \${{ loop.round }}.`;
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
    if (ref.kind === "variant") {
      return this.variantReason(ref, { at, steps, inList });
    }
    return this.readReason(ref, { at, read: steps[of] ?? null });
  }

  private variantReason(
    ref: { step: string; part: VariantPart },
    {
      at,
      steps,
      inList,
    }: { at: string; steps: readonly ReferringStep[]; inList: boolean },
  ): string | null {
    if (inList) {
      return `${at}, but a list does not read the variants of a step.`;
    }
    const read = steps.find((step) => step.id === ref.step) ?? null;
    return read?.foreach !== null &&
      steps.some((step) => step.chooses === ref.step)
      ? null
      : `${at}, but step "${ref.step}" is not a variant step: only a foreach: step a choose: step names has a ${ref.part}.`;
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
    if (read?.anyOutput === true) {
      return null;
    }
    const declared = read?.outputs ?? [];
    return declared.some((output) => output.key === ref.key)
      ? null
      : `${at}, but step "${ref.step}" declares no output "${ref.key}".`;
  }
}
