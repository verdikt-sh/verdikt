import type {
  SnapshotToolStep,
  ToolStep,
} from "@repo/core/modules/flow/domain/flow/tool-step.types";
import {
  DEFAULT_TOOL_TIMEOUT_MS,
  type OfferedTool,
  type ToolInput,
} from "@repo/core/modules/tool/domain/tool/tool.types";

export function toolInput(
  name: string,
  more: Partial<ToolInput> = {},
): ToolInput {
  return {
    name,
    type: "text",
    required: false,
    default: null,
    options: [],
    min: null,
    max: null,
    many: false,
    description: null,
    ...more,
  };
}

export function offeredTool(
  name: string,
  more: Partial<OfferedTool> = {},
): OfferedTool {
  const fingerprint = `print-of-${name}`;
  return {
    name,
    level: "project",
    fingerprint,
    files: [`.verdikt/tools/${name}.py`],
    inputs: [],
    outputs: [],
    problem: null,
    read: {
      name,
      path: `${name}.py`,
      real: `${name}.py`,
      files: [`${name}.py`],
      content: "",
      modifiedAt: new Date(0),
      runner: { language: "py", runsWith: "python3" },
      header: {
        description: null,
        inputs: [],
        outputs: [],
        secrets: [],
        confirm: "none",
        timeoutMs: DEFAULT_TOOL_TIMEOUT_MS,
        notifier: false,
        trigger: false,
        problem: null,
      },
      problem: null,
      helpers: [],
      fingerprint,
    },
    at: { root: "/code/platform", commit: null },
    ...more,
  };
}

export function toolStep(tool: string, more: Partial<ToolStep> = {}): ToolStep {
  return {
    kind: "tool",
    id: null,
    tool,
    given: { kind: "named", values: {} },
    foreach: null,
    outputs: null,
    confirm: false,
    notify: null,
    place: null,
    route: null,
    ...more,
  };
}

export function frozenToolStep(
  id: string,
  more: Partial<SnapshotToolStep> = {},
): SnapshotToolStep {
  return {
    kind: "tool",
    id,
    tool: { name: id, level: "project", fingerprint: `print-of-${id}` },
    given: { kind: "named", values: {} },
    transition: "goes-on",
    foreach: null,
    variantStep: null,
    outputs: null,
    route: null,
    confirm: false,
    notify: null,
    ...more,
  };
}
