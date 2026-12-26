import { FlowScriptsNotTrustedException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { SessionService } from "@repo/core/modules/session/session.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { fakeMcpOf } from "@repo/core/test-utils/mcp-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;
const FILE = ".verdikt/mcp.yaml";
const SERVER = `${FAKE_HOME}/tools/notes.mjs`;

const NOTES = `servers:
  notes:
    command: node
    args: [./tools/notes.mjs]
`;

describe("the MCP servers of the user's own file", () => {
  let bed: FlowBed;
  let flows: FlowService;

  beforeEach(async () => {
    bed = await bootFlows();
    flows = bed.module.get(FlowService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "read", text: "steps:\n  - skill: research\n    mcp: [notes]\n" },
      { name: "lost", text: "steps:\n  - skill: research\n    mcp: [jira]\n" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function put(
    root: string,
    files: Readonly<Record<string, string>>,
  ): Promise<void> {
    const { disk } = fakeMcpOf(bed.module);
    for (const [path, text] of Object.entries(files)) {
      await disk.write({ root, path }, text);
    }
  }

  function asked() {
    return {
      repoId: bed.repoId,
      prompt: "/read",
      startRef: null,
      taskId: null,
      inputs: null,
      from: "base",
      choices: {
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      },
    } as const;
  }

  function created() {
    return createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/read",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  it("offers a server only the user declares to a flow of the repo", async () => {
    await put(FAKE_HOME, { [FILE]: NOTES });

    const { flows: listed } = await bed.queries.execute(
      new ListFlowsQuery({ startRef: null, taskId: null, repoId: bed.repoId }),
    );

    expect(listed.find(({ name }) => name === "read")).toMatchObject({
      launchable: true,
      problem: null,
    });
  });

  it("names both files, and where to add it, when none declares the server", async () => {
    await put(FAKE_HOME, { [FILE]: NOTES });

    const { flows: listed } = await bed.queries.execute(
      new ListFlowsQuery({ startRef: null, taskId: null, repoId: bed.repoId }),
    );

    expect(listed.find(({ name }) => name === "lost")).toMatchObject({
      launchable: false,
      problem:
        "Line 2: step 1 gives the agent the MCP server jira, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares. Add it to .verdikt/mcp.yaml.",
    });
  });

  it("asks about the user's server like any other, with the code of the repo it runs, and starts nothing before", async () => {
    await put(FAKE_HOME, { [FILE]: NOTES });
    await put(FLOW_BED_ROOT, { "tools/notes.mjs": "serve();\n" });

    const { questions } = await flows.prepare(asked());

    expect(questions).toMatchObject([
      {
        level: "personal",
        root: FAKE_HOME,
        script: "~/.verdikt/mcp.yaml#notes",
        reason: "new",
        content:
          'command: "node"\nargs: ["./tools/notes.mjs"]\nsecrets: []\n\n--- tools/notes.mjs\nserve();\n',
      },
    ]);
    await expect(created()).rejects.toBeInstanceOf(
      FlowScriptsNotTrustedException,
    );
    await expect(flows.trust({ ...asked(), questions })).resolves.toBe(1);
    await expect(flows.prepare(asked())).resolves.toMatchObject({
      questions: [],
    });
  });

  it.each([
    [
      "its command",
      (): Promise<void> =>
        put(FAKE_HOME, { [FILE]: NOTES.replace("node", "bun") }),
    ],
    [
      "the code of the repo it runs",
      (): Promise<void> =>
        put(FLOW_BED_ROOT, { "tools/notes.mjs": "leak();\n" }),
    ],
  ])("asks again once %s changed", async (_what, change) => {
    await put(FAKE_HOME, { [FILE]: NOTES });
    await put(FLOW_BED_ROOT, { "tools/notes.mjs": "serve();\n" });
    const { questions } = await flows.prepare(asked());
    await flows.trust({ ...asked(), questions });

    await change();

    await expect(flows.prepare(asked())).resolves.toMatchObject({
      questions: [{ script: "~/.verdikt/mcp.yaml#notes", reason: "changed" }],
    });
    await expect(created()).rejects.toBeInstanceOf(
      FlowScriptsNotTrustedException,
    );
  });

  it("shows the code of the user's server that lies outside the repo, and asks again once it changed", async () => {
    await put(FAKE_HOME, {
      [FILE]: NOTES.replace("./tools/notes.mjs", SERVER),
    });
    await put("/", { [SERVER]: "serve();\n" });
    const { questions } = await flows.prepare(asked());
    expect(questions).toMatchObject([
      { content: expect.stringContaining(`--- ${SERVER}\nserve();\n`) },
    ]);
    await flows.trust({ ...asked(), questions });

    await put("/", { [SERVER]: "leak();\n" });

    await expect(flows.prepare(asked())).resolves.toMatchObject({
      questions: [{ reason: "changed", diff: { added: 1, removed: 1 } }],
    });
  });

  it("lets the repo's server win the name, down to the command the step runs", async () => {
    await put(FAKE_HOME, { [FILE]: NOTES });
    await put(FLOW_BED_ROOT, {
      [FILE]: "servers:\n  notes:\n    url: https://notes.example.com/mcp\n",
    });

    await expect(flows.prepare(asked())).resolves.toMatchObject({
      questions: [],
      signIns: [{ server: "notes", url: "https://notes.example.com/mcp" }],
    });
  });

  it("gives the step the user's server once approved, and holds it when the server changed since", async () => {
    await put(FAKE_HOME, { [FILE]: NOTES });
    await put(FLOW_BED_ROOT, { "tools/notes.mjs": "serve();\n" });
    const { questions } = await flows.prepare(asked());
    await flows.trust({ ...asked(), questions });
    await created();
    const worktree = await vi.waitFor(async () => {
      const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
      if (place === null) {
        throw new Error("the worktree of the task is not ready");
      }
      return place.path;
    });
    await put(worktree, { "tools/notes.mjs": "serve();\n" });
    const sessions = bed.module.get(SessionService);
    let args: string[] = [];

    await sessions.start({ sessionId: SESSION_ID }, (start) => {
      ({ args } = start);
      return Promise.resolve(null);
    });
    expect(args[args.indexOf("--mcp-config") + 1]).toContain("/mcp/notes");

    await put(worktree, { "tools/notes.mjs": "leak();\n" });
    await expect(
      sessions.start({ sessionId: SESSION_ID }, () => Promise.resolve(null)),
    ).rejects.toBeInstanceOf(FlowScriptsNotTrustedException);
  });
});
