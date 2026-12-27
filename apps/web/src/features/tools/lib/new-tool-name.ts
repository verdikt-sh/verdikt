import type { ToolSummary } from "@repo/sdk";

export type NewToolNameProblem = "TOOL.NAME_REFUSED" | "TOOL.NAME_TAKEN";

export const NEW_TOOL_NAME_MAX_LENGTH = 64;

const NAME = /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)+$/u;

const PAGES: ReadonlySet<string> = new Set(["edit", "new"]);

export function newToolNameProblem(
  typed: string,
  tools: readonly Pick<ToolSummary, "name">[],
): NewToolNameProblem | null {
  const name = typed.trim();
  if (name === "") {
    return null;
  }
  if (
    name.length > NEW_TOOL_NAME_MAX_LENGTH ||
    !NAME.test(name) ||
    PAGES.has(name.slice(0, name.indexOf("/")))
  ) {
    return "TOOL.NAME_REFUSED";
  }
  return tools.some((tool) => tool.name.toLowerCase() === name)
    ? "TOOL.NAME_TAKEN"
    : null;
}
