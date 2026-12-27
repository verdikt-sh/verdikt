import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { closestWord } from "@repo/core/libs/spelling/closest-word";
import {
  ToolInputValueVO,
  type ToolValueMismatch,
} from "@repo/core/libs/value-objects/tool-input-value.vo";
import type {
  FlowSnapshot,
  FrozenScript,
  ItemValue,
  SnapshotStep,
  SkillStep,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  GivenValue,
  GivenValues,
  NamedTools,
  SnapshotToolStep,
  ToolStep,
} from "@repo/core/modules/flow/domain/flow/tool-step.types";
import type {
  VariantStep,
  VariantValues,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import {
  FlowReferenceDomainService,
  MASK,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import type { OutputValues } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.types";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import type {
  OfferedTool,
  ToolInput,
  ToolVersion,
} from "@repo/core/modules/tool/domain/tool/tool.types";

export interface ToolStepCheck {
  step: ToolStep;
  index: number;
  tools: readonly OfferedTool[];
}

export interface NamedToolsCheck {
  step: SkillStep;
  index: number;
  tools: readonly OfferedTool[];
}

export interface ToolSnapshotInput {
  id: string;
  tools: readonly OfferedTool[];
  scripts: ReadonlyMap<string, FrozenScript>;
  variantStep: VariantStep | null;
}

export interface GivenAt {
  round: number;
  outputs: OutputValues;
  item: ItemValue | null;
  variants: VariantValues;
}

export interface WrittenValues {
  with: Record<string, string> | null;
  arguments: string[] | null;
}

export interface ToolsOfSteps {
  tools: OfferedTool[];
  needed: string[];
  named: string[];
}

interface GivenInput {
  at: string;
  tool: string;
  input: ToolInput;
  value: GivenValue | null;
}

const REFERENCE_START = "${{";

const MISMATCHES: Readonly<Record<ToolValueMismatch, string>> = {
  "not-an-option": "which is not one of its options",
  "not-a-switch": "which is not true or false",
  "not-a-number": "which is not a number",
  "out-of-range": "which is outside its min and max",
};

function versionOf({ name, level, fingerprint }: OfferedTool): ToolVersion {
  return { name, level, fingerprint };
}

function hasValue(value: GivenValue): boolean {
  return typeof value === "string" ? value.trim() !== "" : value.length > 0;
}

export function isNamedBy(
  tool: Pick<OfferedTool, "name">,
  name: string,
): boolean {
  return tool.name === name || tool.name.startsWith(`${name}/`);
}

export function textsOf(given: GivenValues): string[] {
  return given.kind === "arguments"
    ? given.values
    : Object.values(given.values).flat();
}

@Injectable()
export class ToolStepDomainService {
  public constructor(
    private readonly references: FlowReferenceDomainService,
    private readonly frozen: FrozenStepDomainService,
  ) {}

  public problemOf({ step, index, tools }: ToolStepCheck): string | null {
    const at = `Step ${String(index + 1)}`;
    const tool = tools.find(({ name }) => name === step.tool) ?? null;
    if (tool === null) {
      return `${at} runs ${step.tool}, which is not a tool.`;
    }
    if (tool.problem !== null) {
      return `${at} runs ${step.tool}, a tool with a problem: ${tool.problem}`;
    }
    return step.given.kind === "arguments"
      ? tool.inputs.length === 0
        ? null
        : `${at} gives ${step.tool} a list of arguments, but the tool has inputs: name each one in with:.`
      : this.namedProblem(step.given.values, { at, tool });
  }

  public namesProblem({ step, index, tools }: NamedToolsCheck): string | null {
    const unknown =
      step.tools.find((name) => !tools.some((tool) => isNamedBy(tool, name))) ??
      null;
    return unknown === null
      ? null
      : `Step ${String(index + 1)} names ${unknown} in its tools:, which is neither a tool nor a folder of tools.`;
  }

  public completed(
    steps: readonly Step[],
    tools: readonly OfferedTool[],
  ): Step[] {
    return steps.map((step) =>
      step.kind === "tool"
        ? { ...step, outputs: this.outputsOf(step.tool, tools) }
        : step,
    );
  }

  public namedBy(
    names: readonly string[],
    tools: readonly OfferedTool[],
  ): NamedTools[] {
    return names.map((name) => ({
      name,
      versions: tools.filter((tool) => isNamedBy(tool, name)).map(versionOf),
    }));
  }

  public namedLine(named: readonly NamedTools[]): string | null {
    const names = named.map(({ name, versions }) =>
      versions.some((tool) => tool.name === name) ? name : `${name}/`,
    );
    const last = names.at(-1);
    return last === undefined
      ? null
      : this.toolsLine(
          names.length === 1
            ? last
            : `${names.slice(0, -1).join(", ")} and ${last}`,
        );
  }

  public toolsLine(tools: string): string {
    return `For this step, use the tools ${tools}.`;
  }

  public usedBy(
    steps: readonly SnapshotStep[],
    offered: readonly OfferedTool[],
  ): ToolsOfSteps {
    const played = steps.flatMap((step) =>
      step.kind === "flow" ? [step, ...step.flow.steps] : [step],
    );
    const needed = played.flatMap((step) =>
      step.kind === "tool" ? [step.tool] : [],
    );
    const named = played.flatMap((step) =>
      step.kind === "skill" ? step.tools : [],
    );
    const versions = [...needed, ...named.flatMap((one) => one.versions)];
    const isUsed = (tool: OfferedTool): boolean =>
      versions.some(
        ({ name, level, fingerprint }) =>
          tool.name === name &&
          tool.level === level &&
          tool.fingerprint === fingerprint,
      );
    return {
      tools: [
        ...new Map(
          offered.filter(isUsed).map((tool) => [tool.name, tool]),
        ).values(),
      ],
      needed: [...new Set(needed.map(({ name }) => name))],
      named: [...new Set(named.map(({ name }) => name))],
    };
  }

  public snapshotOf(
    step: ToolStep,
    { id, tools, scripts, variantStep }: ToolSnapshotInput,
  ): SnapshotToolStep {
    const tool = tools.find(({ name }) => name === step.tool);
    if (tool === undefined) {
      throw new ArgumentInvalidException(
        `the tool ${step.tool} of a flow was not read at its launch`,
      );
    }
    return {
      kind: "tool",
      id,
      tool: versionOf(tool),
      given: step.given,
      transition: "goes-on",
      foreach: step.foreach,
      variantStep,
      outputs: this.frozen.outputsOf(this.outputsOf(step.tool, tools), scripts),
      route: this.frozen.routeOf(step.route),
      confirm: step.confirm,
      notify: this.frozen.notifyOf(step.notify, scripts),
    };
  }

  public valuesOf(
    step: SnapshotToolStep,
    { snapshot, at }: { snapshot: FlowSnapshot; at: GivenAt },
  ): GivenValues {
    const values = {
      ...at,
      inputs: snapshot.inputs.map((input) => ({ ...input, secret: false })),
      item: at.item === null ? null : { step: step.id, value: at.item },
    };
    return this.filled(step.given, (text) =>
      this.references.inlined(text, { values, secret: () => false }),
    );
  }

  public shownOf(
    step: SnapshotToolStep,
    { snapshot, at }: { snapshot: FlowSnapshot; at: GivenAt },
  ): GivenValues {
    const item =
      at.item !== null && this.references.listsSecret(step.id, snapshot)
        ? MASK
        : at.item;
    const values = {
      ...at,
      inputs: snapshot.inputs,
      item: item === null ? null : { step: step.id, value: item },
    };
    return this.filled(step.given, (text) =>
      this.references.inlined(text, {
        values,
        secret: (one) => this.references.isSecretOutput(one, snapshot.steps),
      }),
    );
  }

  public writtenOf(given: GivenValues): WrittenValues {
    return given.kind === "arguments"
      ? { with: null, arguments: given.values }
      : {
          with: Object.fromEntries(
            Object.entries(given.values).map(([name, value]) => [
              name,
              [value].flat().join(", "),
            ]),
          ),
          arguments: null,
        };
  }

  public payloadOf(
    step: SnapshotToolStep,
    { snapshot, at }: { snapshot: FlowSnapshot; at: GivenAt },
  ): string {
    const written = this.writtenOf(this.shownOf(step, { snapshot, at }));
    const lines =
      written.arguments ??
      Object.entries(written.with ?? {}).map(
        ([name, value]) => `${name}: ${value}`,
      );
    return lines.length === 0
      ? step.tool.name
      : [step.tool.name, "", ...lines].join("\n");
  }

  private filled(
    given: GivenValues,
    fill: (text: string) => string,
  ): GivenValues {
    if (given.kind === "arguments") {
      return { kind: "arguments", values: given.values.map(fill) };
    }
    return {
      kind: "named",
      values: Object.fromEntries(
        Object.entries(given.values).map(([name, value]) => [
          name,
          typeof value === "string" ? fill(value) : value.map(fill),
        ]),
      ),
    };
  }

  private outputsOf(
    name: string,
    tools: readonly OfferedTool[],
  ): ToolStep["outputs"] {
    const outputs = tools.find((tool) => tool.name === name)?.outputs ?? [];
    return outputs.length === 0
      ? null
      : outputs.map((output) => ({
          key: output.name,
          type: output.type,
          required: false,
          secret: false,
          refresh: null,
          show: true,
        }));
  }

  private namedProblem(
    values: Readonly<Record<string, GivenValue>>,
    { at, tool }: { at: string; tool: OfferedTool },
  ): string | null {
    const names = tool.inputs.map(({ name }) => name);
    const [unknown] = Object.keys(values).filter(
      (name) => !names.includes(name),
    );
    if (unknown !== undefined) {
      if (names.length === 0) {
        return `${at} gives ${tool.name} the input "${unknown}", but the tool declares no input: write with: as a list of arguments.`;
      }
      const closest = closestWord(unknown, names);
      const hint = closest === null ? "" : ` Did you mean "${closest}"?`;
      return `${at} gives ${tool.name} the input "${unknown}", which it does not have.${hint}`;
    }
    for (const input of tool.inputs) {
      const value = Object.hasOwn(values, input.name)
        ? (values[input.name] ?? null)
        : null;
      const reason = this.inputProblem({ at, tool: tool.name, input, value });
      if (reason !== null) {
        return reason;
      }
    }
    return null;
  }

  private inputProblem({ at, tool, input, value }: GivenInput): string | null {
    if (value === null || !hasValue(value)) {
      return input.required && input.default === null
        ? `${at} runs ${tool} without its input "${input.name}", which is required.`
        : null;
    }
    if (typeof value !== "string" && !input.many) {
      return `${at} gives the input "${input.name}" of ${tool} a list, but it takes one value.`;
    }
    for (const written of [value].flat()) {
      const mismatch = written.includes(REFERENCE_START)
        ? null
        : new ToolInputValueVO({ input, written }).mismatch();
      if (mismatch !== null) {
        return `${at} gives the input "${input.name}" of ${tool} the value "${written}", ${MISMATCHES[mismatch]}.`;
      }
    }
    return null;
  }
}
