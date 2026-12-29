import type {
  StartFlowTrust,
  StartTool,
  StartTools,
  ToolCallDetail,
  ToolDetail,
  ToolGroups,
  ToolInput,
  ToolQuestion,
  ToolSummary,
  ToolTrustAsk,
} from "@repo/sdk";
import type { ToolConversation } from "@repo/sdk/task";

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
    notifier: false,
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
    runsIn: "~/code/platform",
    failure: null,
    outputs: [],
    ...more,
  };
}

export function startTool(
  more: Partial<StartTool> & { name: string },
): StartTool {
  return {
    script: `${more.name}.sh`,
    language: "sh",
    description: null,
    secrets: [],
    confirm: "none",
    helpers: [],
    loadsOutside: false,
    reason: "new",
    fingerprint: `${more.name}-one`,
    content: `--- ${more.name}.sh\n#!/usr/bin/env bash\necho ${more.name}\n`,
    diff: null,
    changedBy: null,
    changedAt: null,
    ...more,
  };
}

export function startTools(
  questions: StartTool[],
  more: Partial<StartTools> = {},
): StartTools {
  return {
    branch: "feat/stats",
    questions,
    canLeaveOut: true,
    secrets: [],
    ...more,
  };
}

export function flowTrust(
  more: Partial<StartFlowTrust> & { flow: string },
): StartFlowTrust {
  const before = "version: 2\nsteps:\n  - tool: videos/fetch\n";
  return {
    level: "project",
    path: `.verdikt/flows/${more.flow}.yaml`,
    reason: "branch",
    branch: "sam/fetch-videos",
    base: "origin/main",
    content: before.replace("steps:", "trust-tools: true\nsteps:"),
    diff: {
      added: 1,
      removed: 0,
      lines: [
        { change: "same", before: 1, after: 1, text: "version: 2" },
        { change: "added", before: null, after: 2, text: "trust-tools: true" },
        { change: "same", before: 2, after: 3, text: "steps:" },
      ],
    },
    changedBy: "Sam",
    changedAt: "2026-09-14T10:00:00.000Z",
    tools: [],
    fingerprint: `${more.flow}-one`,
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

export function toolQuestion(
  ask: ToolQuestion["ask"],
  more: Partial<ToolQuestion> = {},
): ToolQuestion {
  return {
    id: "0190a4c0-0000-7000-8000-0000000000d1",
    callId: "0190a4c0-0000-7000-8000-0000000000c1",
    taskId: "one",
    askedAt: "2026-11-02T10:00:00.000Z",
    caller: {
      kind: "agent",
      taskId: "one",
      sessionId: "session",
      agent: "Claude",
    },
    by: "Claude",
    repoId: toolRepoId("platform"),
    name: "clients/add",
    level: "project",
    file: ".verdikt/tools/clients/add.py",
    description: "Add a client to the list.",
    fingerprint: "one",
    ask,
    ...more,
  };
}

export function trustAsk(more: Partial<ToolTrustAsk> = {}): ToolTrustAsk {
  return {
    kind: "trust",
    trust: "new",
    language: "py",
    content: "--- clients/add.py\nprint(1)\nprint(2)\n",
    diff: null,
    helpers: [],
    loadsOutside: false,
    secrets: [],
    confirm: "none",
    before: null,
    changedInTask: true,
    changedBy: null,
    inRepoAtStart: false,
    newInCheckout: false,
    mayKeep: true,
    ...more,
  };
}

export function toolConversation(
  more: Partial<ToolConversation> & { status?: "idle" | "working" } = {},
): ToolConversation {
  const { status = "idle", ...rest } = more;
  const sessionId = "0190a4c0-0000-7000-9000-0000000000f1";
  const lastActiveAt = "2026-12-19T09:00:00.000Z";
  return {
    task: {
      id: "0190a4c0-0000-7000-8000-0000000000f1",
      title: "Change clients/add",
      orgId: null,
      pinned: false,
      pickedUp: null,
      sessions: [
        {
          id: sessionId,
          title: "Change clients/add",
          status,
          markedUnread: false,
          state: "on",
          lastActiveAt,
          conversationMissing: false,
          agent: "claude",
        },
      ],
      repoName: "platform",
      branch: "main",
      worktree: {
        kind: "checkout",
        status: "ready",
        path: "/code/platform",
        failure: null,
      },
      state: "on",
    },
    sessionId,
    repoId: toolRepoId("platform"),
    toolName: "clients/add",
    level: "project",
    path: ".verdikt/tools/clients/add.sh",
    request: "Add a limit option",
    purpose: "change",
    startedAt: lastActiveAt,
    ...rest,
  };
}
