import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { details } from "@repo/host/command/command-text";
import { ToolNames } from "@repo/host/command/tool-names";
import type { ToolInput } from "@repo/sdk";

function inputSaid({
  name,
  type,
  required,
  default: fallback,
  options,
  many,
  description,
}: ToolInput): string {
  const facts = [
    options.length === 0 ? type : options.join(" | "),
    ...(many ? ["several"] : []),
    ...(required ? ["needed"] : []),
    ...(fallback === null ? [] : [`${fallback} by default`]),
  ];
  return `  --${name}  ${facts.join(", ")}${description === null ? "" : `. ${description}`}`;
}

export class ToolShowRunner implements CommandRunner<"tool show"> {
  public async plan({
    words,
    options,
    at,
  }: RunnerInput<"tool show">): Promise<CommandPlan> {
    const { detail, repoId } = await new ToolNames(at).read(
      words.tool,
      options,
    );
    const { uses } = await at.host.tool.uses();
    const use =
      uses.find((one) => one.repoId === repoId && one.name === detail.name) ??
      null;
    return show(
      { tool: detail, use },
      [
        details([
          ["tool", detail.name],
          ["does", detail.description],
          ["of", detail.repoName ?? "you"],
          ["file", detail.file],
          ["runs with", detail.runsWith],
          ["trust", detail.trust],
          ["problem", detail.problem?.reason ?? null],
          ["secrets", detail.secrets.join(", ") || null],
          ["asks first", detail.confirm === "none" ? null : detail.confirm],
          ["used by", use?.usedBy.join(", ") || null],
          ["allowed in", use?.allowedIn.join(", ") || null],
        ]),
        `Inputs:\n${detail.inputs.map(inputSaid).join("\n") || "  none declared"}`,
        `Outputs:\n${detail.outputs.map(({ name, type }) => `  ${name}  ${type}`).join("\n") || "  none declared"}`,
        `Script:\n${detail.source.trimEnd()}`,
      ].join("\n\n"),
    );
  }
}
