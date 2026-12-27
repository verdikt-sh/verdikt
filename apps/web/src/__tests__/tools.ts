import type {
  ToolCallDetail,
  ToolDetail,
  ToolGroups,
  ToolInput,
  ToolSummary,
} from "@repo/sdk";

const REPO_IDS: Readonly<Record<string, string>> = {
  platform: "0190a4c0-0000-7000-8000-0000000000aa",
  website: "0190a4c0-0000-7000-8000-0000000000bb",
};

export function toolInput(
  name: string,
  more: Partial<ToolInput> = {},
): ToolInput {
  return {
    name,
    type: "text",
    required: true,
    default: null,
    options: [],
    min: null,
    max: null,
    many: false,
    description: null,
    ...more,
  };
}

export function toolSummary(
  more: Partial<ToolSummary> & { name: string },
): ToolSummary {
  const script = `${more.name}.sh`;
  return {
    level: "project",
    repoName: "platform",
    file: `.verdikt/tools/${script}`,
    script,
    language: "sh",
    runsWith: "bash",
    description: null,
    inputs: [],
    outputs: [],
    secrets: [],
    confirm: "none",
    timeoutMs: 600_000,
    trust: "trusted",
    helpers: [],
    problem: null,
    hidesPersonal: false,
    hiddenIn: [],
    ...more,
  };
}

export function toolDetail(
  tool: ToolSummary,
  more: Partial<ToolDetail> = {},
): ToolDetail {
  const source = "#!/usr/bin/env bash\necho done\n";
  return {
    ...tool,
    source,
    approval: {
      fingerprint: "one",
      content: `--- ${tool.script}\n${source}`,
      holdsMore: false,
      loadsOutside: false,
      diff: null,
    },
    changedBy: null,
    changedAt: null,
    runsIn: "~/code/platform",
    foundSecrets: [],
    envFileUnreadable: false,
    ...more,
  };
}

export function toolCall(
  more: Partial<ToolCallDetail> & { name: string },
): ToolCallDetail {
  const at = new Date().toISOString();
  return {
    id: "0190a4c0-0000-7000-8000-0000000000c1",
    level: "project",
    caller: { kind: "person" },
    given: {
      values: {},
      arguments: [],
      masked: { values: [], arguments: false },
    },
    status: "passed",
    ending: "code",
    exitCode: 0,
    createdAt: at,
    startedAt: at,
    endedAt: at,
    failure: null,
    outputs: [],
    ...more,
  };
}

export function toolRepoId(repoName: string): string {
  const id = REPO_IDS[repoName];
  if (id === undefined) throw new Error(`No repo ${repoName}`);
  return id;
}

export function toolGroups(
  repos: Readonly<Record<string, ToolSummary[]>>,
  personal: ToolSummary[] = [],
): ToolGroups {
  return {
    groups: Object.entries(repos).map(([repoName, tools]) => ({
      repoId: toolRepoId(repoName),
      repoName,
      tools: tools.map((tool) => ({ ...tool, repoName })),
    })),
    personal,
  };
}
