import { Injectable } from "@nestjs/common";
import type {
  FlowSnapshot,
  InputValue,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import {
  FlowReferenceDomainService,
  MASK,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";

export interface LaunchNoteInput {
  title: string;
  start: string | null;
  flow: FlowSnapshot;
}

const STEP_KINDS: Readonly<Record<SnapshotStep["kind"], string>> = {
  skill: "skill",
  script: "script",
  tool: "tool",
  ask: "question",
  choose: "choice",
  merge: "merge",
  flow: "sub-flow",
  workflow: "workflow",
};

const MARKDOWN = /[\\`*<[\]|~]|(?<!\w)_|_(?!\w)|&(?=#?\w+;)/gu;

function escaped(text: string): string {
  return text.replace(MARKDOWN, (mark) => `\\${mark}`);
}

function code(text: string): string {
  return `\`${text}\``;
}

@Injectable()
export class LaunchNoteDomainService {
  public constructor(
    private readonly inputs: FlowInputDomainService,
    private readonly references: FlowReferenceDomainService,
  ) {}

  public noteOf({ title, start, flow }: LaunchNoteInput): string {
    return [
      `# ${escaped(title)}`,
      this.commandOf(flow),
      ...(start === null ? [] : [`Started from ${code(start)}.`]),
      ...(flow.inputs.length === 0
        ? []
        : ["## Inputs", this.tableOf(flow.inputs)]),
      "## Steps",
      `${flow.steps.map((step, index) => this.lineOf(step, index)).join("\n")}\n`,
    ].join("\n\n");
  }

  private commandOf(flow: FlowSnapshot): string {
    return flow.argument === ""
      ? this.inputs.titleOf(
          { flow: flow.name, argument: "" },
          flow.inputs.length === 0 ? null : flow.inputs,
        )
      : `/${flow.name} ${this.references.shownArgument(flow)}`;
  }

  private tableOf(inputs: readonly InputValue[]): string {
    return [
      "| Input | Value |",
      "| --- | --- |",
      ...inputs.map(
        (input) => `| ${escaped(input.name)} | ${this.shownIn(input)} |`,
      ),
    ].join("\n");
  }

  private shownIn({ value, type, secret }: InputValue): string {
    if (secret) {
      return MASK;
    }
    const line = value
      .split("\n")
      .map((part) => part.trim())
      .filter((part) => part !== "")
      .join(type === "list" ? ", " : " ");
    return type === "url" ? line.replaceAll("|", "%7C") : escaped(line);
  }

  private lineOf(step: SnapshotStep, index: number): string {
    const subject = this.subjectOf(step);
    return [
      `${String(index + 1)}. **${escaped(step.id)}**`,
      STEP_KINDS[step.kind],
      ...(subject === null ? [] : [code(subject)]),
    ].join(" · ");
  }

  private subjectOf(step: SnapshotStep): string | null {
    if (step.kind === "script") {
      return step.script.path;
    }
    if (step.kind === "tool") {
      return step.tool.name;
    }
    if (step.kind === "skill") {
      return `/${step.skill}`;
    }
    if (step.kind === "workflow") {
      return step.workflow;
    }
    return step.kind === "flow" ? `/${step.flow.ref.name}` : null;
  }
}
