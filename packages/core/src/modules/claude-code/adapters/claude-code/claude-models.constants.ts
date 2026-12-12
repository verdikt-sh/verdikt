import type {
  ClaudeEffort,
  ClaudeModel,
  ClaudeVersionedHookEvent,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";

export const CLAUDE_EFFORTS: readonly ClaudeEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export const CLAUDE_EFFORT_SINCE: Readonly<
  Record<ClaudeEffort, readonly [number, number, number]>
> = {
  low: [2, 1, 38],
  medium: [2, 1, 38],
  high: [2, 1, 38],
  max: [2, 1, 72],
  xhigh: [2, 1, 111],
};

export const CLAUDE_VERSIONED_HOOK_EVENTS: readonly ClaudeVersionedHookEvent[] =
  ["UserPromptExpansion", "PostModelSwitch"];

export const CLAUDE_HOOK_EVENT_SINCE: Readonly<
  Record<ClaudeVersionedHookEvent, readonly [number, number, number]>
> = {
  UserPromptExpansion: [2, 1, 116],
  PostModelSwitch: [2, 1, 251],
};

export const CLAUDE_HAIKU = "haiku";

export const CLAUDE_SONNET = "sonnet";

export const CLAUDE_MODELS: readonly ClaudeModel[] = [
  {
    value: "fable",
    displayName: "Fable",
    description: "For the hardest tasks",
    effortLevels: CLAUDE_EFFORTS,
    supportsFastMode: false,
    isDefault: false,
    disabled: false,
    version: null,
    older: false,
    resolvedModel: null,
  },
  {
    value: "opus",
    displayName: "Opus",
    description: "For complex tasks",
    effortLevels: CLAUDE_EFFORTS,
    supportsFastMode: true,
    isDefault: false,
    disabled: false,
    version: null,
    older: false,
    resolvedModel: null,
  },
  {
    value: CLAUDE_SONNET,
    displayName: "Sonnet",
    description: "Fast and capable",
    effortLevels: CLAUDE_EFFORTS,
    supportsFastMode: false,
    isDefault: false,
    disabled: false,
    version: null,
    older: false,
    resolvedModel: null,
  },
  {
    value: CLAUDE_HAIKU,
    displayName: "Haiku",
    description: "Fastest, for small tasks",
    effortLevels: [],
    supportsFastMode: false,
    isDefault: false,
    disabled: false,
    version: null,
    older: false,
    resolvedModel: null,
  },
];
