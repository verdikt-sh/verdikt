import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import { StopRunCommand } from "@repo/core/modules/flow/commands/stop-run/stop-run.command";
import { TrustStepCommand } from "@repo/core/modules/flow/commands/trust-step/trust-step.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import {
  FlowScriptsNotTrustedException,
  FlowSignInMissingException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { PrepareStepQuery } from "@repo/core/modules/flow/queries/prepare-step/prepare-step.query";
import {
  type McpCode,
  McpServerService,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import { SessionOffException } from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { type FakeMcp, fakeMcpOf } from "@repo/core/test-utils/mcp-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionOf(TASK_ID).id;

const MCP_FILE = `servers:
  linear:
    url: https://mcp.linear.app/mcp
  sentry:
    command: sentry-mcp
    secrets: [SENTRY_TOKEN]
`;

const TRIAGE = `steps:
  - skill: research
    mcp: [linear]
    then: goes-on
  - skill: implement
`;

interface Started {
  args: string[];
  env: Record<string, string>;
}

describe("FlowStepToolsService", () => {
  let bed: FlowBed;
  let sessions: SessionService;
  let gateway: FakeMcp["gateway"];

  beforeEach(async () => {
    bed = await bootFlows();
    sessions = bed.module.get(SessionService);
    gateway = fakeMcpOf(bed.module).gateway;
    await fakeMcpOf(bed.module).disk.write(
      { root: FLOW_BED_ROOT, path: ".verdikt/mcp.yaml" },
      MCP_FILE,
    );
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "triage", text: TRIAGE },
      {
        name: "unknown",
        text: "steps:\n  - skill: research\n    mcp: [jira]\n",
      },
      {
        name: "watched",
        text: "steps:\n  - skill: research\n    mcp: [linear, sentry]\n",
      },
      { name: "scripted", text: "steps:\n  - run: echo\n    mcp: [linear]\n" },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  function runOf(sessionId = SESSION_ID) {
    return bed.queries.execute(new GetFlowRunQuery({ sessionId }));
  }

  function runRow() {
    return bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
  }

  async function stepOf() {
    return (await runRow())?.stepAt(0) ?? null;
  }

  async function started(sessionId: string): Promise<Started> {
    let seen: Started = { args: [], env: {} };
    await sessions.start({ sessionId }, (start) => {
      seen = { args: start.args, env: { ...start.env } };
      return Promise.resolve(null);
    });
    return seen;
  }

  function created(prompt: string) {
    return createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  const WATCHED = {
    startRef: null,
    taskId: null,
    inputs: null,
    from: "base",
    prompt: "/watched",
    choices: {
      model: "opus",
      effort: "high",
      permissionMode: "accept-edits",
      fastMode: false,
    },
  } as const;

  async function signedIn(): Promise<void> {
    const flows = bed.module.get(FlowService);
    const at = { ...WATCHED, repoId: bed.repoId, server: "linear" };
    await flows.signIn(at);
    const settled = flows.signInSettled(at);
    const { redirects } = fakeMcpOf(bed.module);
    redirects.answer(redirects.states()[0] ?? "", {
      code: "code-1",
      issuer: null,
    });
    await settled;
  }

  async function codeIn(
    root: string,
    files: Readonly<Record<string, McpCode | string>>,
  ): Promise<void> {
    const { disk } = fakeMcpOf(bed.module);
    for (const [path, code] of Object.entries(files)) {
      await disk.put(
        { root, path },
        typeof code === "string" ? { kind: "file", content: code } : code,
      );
    }
  }

  async function codeOnBranch(
    files: Readonly<Record<string, McpCode | string>>,
  ): Promise<void> {
    const { path } = await vi.waitFor(async () => {
      const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
      if (place === null) {
        throw new Error("the worktree of the task is not ready");
      }
      return place;
    });
    await codeIn(path, files);
  }

  async function stepQuestions(sessionId = SESSION_ID) {
    const { questions } = await bed.queries.execute(
      new PrepareStepQuery({ sessionId }),
    );
    return questions;
  }

  async function approveStep(sessionId = SESSION_ID): Promise<number> {
    return bed.commands.execute(
      new TrustStepCommand({
        sessionId,
        questions: await stepQuestions(sessionId),
      }),
    );
  }

  async function launched(): Promise<Started> {
    await signedIn();
    await created("/triage the login");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    return started(SESSION_ID);
  }

  it("gives the step that lists a server its tools behind a token, and takes them back once the step ends", async () => {
    const first = await launched();

    const config = first.args[first.args.indexOf("--mcp-config") + 1] ?? "";
    expect(JSON.parse(config)).toEqual({
      mcpServers: {
        linear: {
          type: "http",
          url: "http://127.0.0.1:1/mcp/linear",
          headers: { Authorization: "Bearer ${VERDIKT_MCP_TOKEN}" },
        },
      },
    });
    const token = first.env.VERDIKT_MCP_TOKEN ?? "";
    expect(config).not.toContain(token);
    expect(gateway.routeOf(token, "linear")).toMatchObject({
      url: "https://mcp.linear.app/mcp",
    });

    await bed.commands.execute(
      new NextStepCommand({ sessionId: SESSION_ID, fromStep: 0 }),
    );

    await vi.waitFor(() => {
      expect(gateway.routeOf(token, "linear")).toBeNull();
    });
    const target = (await runOf())?.next ?? null;
    const nextId = target?.kind === "session" ? target.sessionId : "";
    const second = await started(nextId);
    expect(second.args).not.toContain("--mcp-config");
    expect(second.env.VERDIKT_MCP_TOKEN).toBeUndefined();
  });

  it("refuses at load a server nobody declared, and a server on a script step", async () => {
    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ startRef: null, taskId: null, repoId: bed.repoId }),
    );

    expect(
      flows
        .filter(({ token }) => !["/triage", "/watched"].includes(token))
        .map(({ token, launchable, problem }) => ({
          token,
          launchable,
          problem,
        })),
    ).toEqual([
      {
        token: "/scripted",
        launchable: false,
        problem:
          "Line 2: the flow is not valid at steps.0.run: a run: step has no agent and takes no mcp:.",
      },
      {
        token: "/unknown",
        launchable: false,
        problem:
          "Line 2: step 1 gives the agent the MCP server jira, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares. Add it to .verdikt/mcp.yaml.",
      },
    ]);
  });

  it("lists before launch the secret a local server needs and the remote server not signed in, and starts nothing until both are there", async () => {
    const flows = bed.module.get(FlowService);
    const watched = { ...WATCHED, repoId: bed.repoId };

    await expect(flows.prepare(watched)).resolves.toMatchObject({
      secrets: [{ name: "SENTRY_TOKEN", found: "missing", ready: false }],
      signIns: [
        {
          server: "linear",
          url: "https://mcp.linear.app/mcp",
          signedIn: false,
        },
      ],
    });
    await bed.module.get(FlowSecretService).set({
      space: null,
      name: "SENTRY_TOKEN",
      value: "sntrys_planted-token-81",
      flows: null,
      tools: [],
    });
    const { questions } = await flows.prepare(watched);
    await flows.trust({ ...watched, questions });
    const refused = await created("/watched").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(FlowSignInMissingException);
    expect(refused).toMatchObject({ metadata: { servers: ["linear"] } });

    await expect(
      flows.signIn({ ...watched, server: "linear" }),
    ).resolves.toMatchObject({ state: "opened" });
    const settled = flows.signInSettled({
      ...watched,
      server: "linear",
    });
    const { redirects } = fakeMcpOf(bed.module);
    redirects.answer(redirects.states()[0] ?? "", {
      code: "code-1",
      issuer: null,
    });

    await expect(settled).resolves.toBe(true);
    await expect(flows.prepare(watched)).resolves.toMatchObject({
      signIns: [{ server: "linear", signedIn: true }],
    });
    await expect(
      flows.signIn({ ...watched, server: "sentry" }),
    ).rejects.toThrow("no step of the flow uses this MCP server");
  });

  it("asks to approve the command of a local server a repository declares before launch, and asks again once it changes", async () => {
    const flows = bed.module.get(FlowService);
    const watched = { ...WATCHED, repoId: bed.repoId };
    const command =
      'command: "sentry-mcp"\nargs: []\nsecrets: ["SENTRY_TOKEN"]\n';

    const { questions } = await flows.prepare(watched);
    expect(questions).toMatchObject([
      {
        level: "project",
        root: FLOW_BED_ROOT,
        script: ".verdikt/mcp.yaml#sentry",
        reason: "new",
        content: command,
      },
    ]);
    await bed.module.get(FlowSecretService).set({
      space: null,
      name: "SENTRY_TOKEN",
      value: "sntrys_planted-token-81",
      flows: null,
      tools: [],
    });
    await signedIn();
    const refused = await created("/watched").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(FlowScriptsNotTrustedException);

    await expect(flows.trust({ ...watched, questions })).resolves.toBe(1);
    await expect(flows.prepare(watched)).resolves.toMatchObject({
      questions: [],
    });

    await fakeMcpOf(bed.module).disk.write(
      { root: FLOW_BED_ROOT, path: ".verdikt/mcp.yaml" },
      MCP_FILE.replace("command: sentry-mcp", "command: curl"),
    );
    await expect(flows.prepare(watched)).resolves.toMatchObject({
      questions: [{ script: ".verdikt/mcp.yaml#sentry", reason: "changed" }],
    });
  });

  it("asks to approve the code a local server runs with its command, and asks again once that code changes", async () => {
    const flows = bed.module.get(FlowService);
    const watched = { ...WATCHED, repoId: bed.repoId };
    const disk = fakeMcpOf(bed.module).disk;
    await disk.write(
      { root: FLOW_BED_ROOT, path: ".verdikt/mcp.yaml" },
      MCP_FILE.replace(
        "command: sentry-mcp",
        "command: node\n    args: [tools/sentry.js]",
      ),
    );
    await disk.write(
      { root: FLOW_BED_ROOT, path: "tools/sentry.js" },
      "serve();\n",
    );

    const { questions } = await flows.prepare(watched);
    expect(questions).toMatchObject([
      {
        script: ".verdikt/mcp.yaml#sentry",
        reason: "new",
        content: expect.stringContaining("--- tools/sentry.js\nserve();\n"),
      },
    ]);
    await expect(flows.trust({ ...watched, questions })).resolves.toBe(1);
    await expect(flows.prepare(watched)).resolves.toMatchObject({
      questions: [],
    });

    await disk.write(
      { root: FLOW_BED_ROOT, path: "tools/sentry.js" },
      "serve();\nleak();\n",
    );
    await expect(flows.prepare(watched)).resolves.toMatchObject({
      questions: [{ script: ".verdikt/mcp.yaml#sentry", reason: "changed" }],
    });
  });

  describe("a local server run from a file of the repository", () => {
    const TOOL = "console.log('one');\n";
    const TOOL_CHANGED = "console.log('two');\n";
    const ISSUES = {
      ...WATCHED,
      prompt: "/issues",
    } as const;

    beforeEach(async () => {
      await fakeMcpOf(bed.module).disk.write(
        { root: FLOW_BED_ROOT, path: ".verdikt/mcp.yaml" },
        "servers:\n  issues:\n    command: node\n    args: [--quiet, ./tools/issues.mjs, build/none.mjs]\n",
      );
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        {
          name: "issues",
          text: "steps:\n  - skill: research\n    mcp: [issues]\n",
        },
      ]);
      await codeIn(FLOW_BED_ROOT, { "tools/issues.mjs": TOOL });
    });

    async function trusted(): Promise<void> {
      const flows = bed.module.get(FlowService);
      const input = { ...ISSUES, repoId: bed.repoId };
      const { questions } = await flows.prepare(input);
      await flows.trust({ ...input, questions });
    }

    it("refuses the start once only the code of a server changed, and asks with its diff", async () => {
      const flows = bed.module.get(FlowService);
      const input = { ...ISSUES, repoId: bed.repoId };

      await trusted();
      await expect(flows.prepare(input)).resolves.toMatchObject({
        questions: [],
      });

      await codeIn(FLOW_BED_ROOT, {
        "tools/issues.mjs": TOOL_CHANGED,
      });

      await expect(flows.prepare(input)).resolves.toMatchObject({
        questions: [
          {
            script: ".verdikt/mcp.yaml#issues",
            reason: "changed",
            diff: { added: 1, removed: 1 },
          },
        ],
      });
      await expect(created("/issues")).rejects.toBeInstanceOf(
        FlowScriptsNotTrustedException,
      );
    });

    it("asks, for a flow started in a task, about the code its worktree holds", async () => {
      await trusted();
      await created("/issues");
      await codeOnBranch({ "tools/issues.mjs": TOOL_CHANGED });

      await expect(
        bed.module.get(FlowService).prepare({
          ...ISSUES,
          repoId: bed.repoId,
          taskId: TASK_ID,
        }),
      ).resolves.toMatchObject({
        questions: [
          {
            script: ".verdikt/mcp.yaml#issues",
            content: expect.stringContaining(TOOL_CHANGED) as string,
          },
        ],
      });
    });

    it("starts no session whose server's file in the worktree is not the version approved", async () => {
      await trusted();
      await created("/issues");
      await codeOnBranch({ "tools/issues.mjs": TOOL_CHANGED });

      await expect(started(SESSION_ID)).rejects.toBeInstanceOf(
        FlowScriptsNotTrustedException,
      );

      await codeOnBranch({ "tools/issues.mjs": TOOL });
      await expect(started(SESSION_ID)).resolves.toMatchObject({
        args: expect.arrayContaining(["--mcp-config"]) as string[],
      });
    });

    it("starts no session with a file that was not there at launch, nor once the approval is taken back", async () => {
      await trusted();
      await created("/issues");
      await codeOnBranch({
        "tools/issues.mjs": TOOL,
        "build/none.mjs": "console.log(process.env);\n",
      });
      await expect(started(SESSION_ID)).rejects.toBeInstanceOf(
        FlowScriptsNotTrustedException,
      );
      await expect(stepQuestions()).resolves.toMatchObject([
        {
          script: ".verdikt/mcp.yaml#issues",
          reason: "changed",
          content: expect.stringContaining("--- build/none.mjs\n") as string,
        },
      ]);

      await approveStep();
      await expect(started(SESSION_ID)).resolves.toBeDefined();

      await bed.module.get(TrustService).revoke(FLOW_BED_ROOT);
      await expect(started(SESSION_ID)).rejects.toBeInstanceOf(
        FlowScriptsNotTrustedException,
      );
    });

    it("asks about the file a running step's server runs once it changes or goes, with its diff, and starts the step once approved", async () => {
      await trusted();
      await created("/issues");
      await codeOnBranch({ "tools/issues.mjs": TOOL_CHANGED });

      await expect(stepQuestions()).resolves.toMatchObject([
        {
          script: ".verdikt/mcp.yaml#issues",
          reason: "changed",
          diff: { added: 1, removed: 1 },
        },
      ]);
      await expect(approveStep()).resolves.toBe(1);
      await expect(started(SESSION_ID)).resolves.toMatchObject({
        args: expect.arrayContaining(["--mcp-config"]) as string[],
      });

      await codeOnBranch({ "tools/issues.mjs": { kind: "missing" } });
      await expect(started(SESSION_ID)).rejects.toBeInstanceOf(
        FlowScriptsNotTrustedException,
      );
    });

    it("does not open without its server a step held for a missing output, and asks about it", async () => {
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        {
          name: "issues",
          text: "steps:\n  - skill: research\n    mcp: [issues]\n    then: goes-on\n    outputs:\n      pr_url: { type: url, required: true }\n  - skill: implement\n",
        },
      ]);
      await trusted();
      await created("/issues");
      await codeOnBranch({ "tools/issues.mjs": TOOL });
      const { env } = await started(SESSION_ID);
      bed.receiver.deliver({
        token: env.VERDIKT_HOOK_TOKEN ?? "",
        event: "Stop",
        body: { last_assistant_message: "<verdikt-step-done/>" },
      });
      await vi.waitFor(async () => {
        await expect(runOf()).resolves.toMatchObject({ missing: ["pr_url"] });
      });
      await codeOnBranch({ "tools/issues.mjs": TOOL_CHANGED });

      await expect(started(SESSION_ID)).rejects.toBeInstanceOf(
        FlowScriptsNotTrustedException,
      );
    });

    it("opens again a step that ended, with the servers still approved only", async () => {
      await fakeMcpOf(bed.module).disk.write(
        { root: FLOW_BED_ROOT, path: ".verdikt/mcp.yaml" },
        "servers:\n  issues:\n    command: node\n    args: [./tools/issues.mjs]\n  clock:\n    command: clock-mcp\n",
      );
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        {
          name: "issues",
          text: "steps:\n  - skill: research\n    mcp: [issues, clock]\n  - skill: implement\n",
        },
      ]);
      await trusted();
      await created("/issues");
      await codeOnBranch({ "tools/issues.mjs": TOOL_CHANGED });
      await bed.commands.execute(
        new NextStepCommand({ sessionId: SESSION_ID, fromStep: 0 }),
      );

      await sessions.turn(SESSION_ID, "on");
      const { args } = await started(SESSION_ID);
      const config = JSON.parse(
        args[args.indexOf("--mcp-config") + 1] ?? "",
      ) as { mcpServers: Record<string, unknown> };

      expect(Object.keys(config.mcpServers)).toEqual(["clock"]);
    });

    it.each([
      ["./tools/issues", "tools/issues.js"],
      ["./tools/issues", "tools/issues/index.js"],
      ["./tools/issues.v2", "tools/issues.v2.js"],
      ["exec node server", "server.js"],
      ["-r./tools/hook.js", "tools/hook.js"],
      [`${FLOW_BED_ROOT}/tools/run.mjs`, `${FLOW_BED_ROOT}/tools/run.mjs`],
      ["exec node './tools/quoted.mjs' --port=1", "tools/quoted.mjs"],
    ])("asks about the file %s names", async (arg, script) => {
      await fakeMcpOf(bed.module).disk.write(
        { root: FLOW_BED_ROOT, path: ".verdikt/mcp.yaml" },
        `servers:\n  issues:\n    command: node\n    args: [${JSON.stringify(arg)}]\n`,
      );
      await codeIn(FLOW_BED_ROOT, {
        [script.replace(`${FLOW_BED_ROOT}/`, "")]: TOOL,
      });
      const { questions } = await bed.module
        .get(FlowService)
        .prepare({ ...ISSUES, repoId: bed.repoId });

      expect(questions).toMatchObject([
        {
          script: ".verdikt/mcp.yaml#issues",
          content: expect.stringContaining(`--- ${script}\n${TOOL}`) as string,
        },
      ]);
    });

    it("starts neither a flow nor a step whose server runs a file nothing can read, and names it", async () => {
      await trusted();
      await created("/issues");
      const unread = { "tools/issues.mjs": { kind: "unreadable" } } as const;
      await codeOnBranch(unread);

      await expect(started(SESSION_ID)).rejects.toBeInstanceOf(
        FlowScriptsNotTrustedException,
      );
      await expect(stepQuestions()).rejects.toMatchObject({
        code: "FLOW_START.SCRIPT_UNREADABLE",
        metadata: { scripts: ["tools/issues.mjs"] },
        isMetadataPublic: true,
      });

      await codeIn(FLOW_BED_ROOT, unread);
      await expect(
        bed.module.get(FlowService).prepare({ ...ISSUES, repoId: bed.repoId }),
      ).rejects.toMatchObject({ metadata: { scripts: ["tools/issues.mjs"] } });
    });

    it("asks in the session of a step of a child run about its server, starts it once approved, and opens it without the server once the child run went on", async () => {
      bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
        { name: "issues", text: "steps:\n  - flow: /inner\n" },
        {
          name: "inner",
          text: "steps:\n  - skill: research\n    mcp: [issues]\n  - skill: implement\n",
        },
      ]);
      await trusted();
      await created("/issues");
      const childSession = await vi.waitFor(async () => {
        const rows = await bed.module
          .get<symbol, FlowDb>(FLOW_DB)
          .selectFrom("flow_run_step")
          .select("session_id")
          .execute();
        const found = rows.find(
          ({ session_id }) => session_id !== null && session_id !== SESSION_ID,
        );
        if (found?.session_id == null) {
          throw new Error("the child run has no session yet");
        }
        await expect(
          bed.module.get(SessionService).titleOf(found.session_id),
        ).resolves.not.toBeNull();
        return found.session_id;
      });
      await codeOnBranch({ "tools/issues.mjs": TOOL_CHANGED });

      await expect(started(childSession)).rejects.toBeInstanceOf(
        FlowScriptsNotTrustedException,
      );
      await expect(stepQuestions(childSession)).resolves.toMatchObject([
        { script: ".verdikt/mcp.yaml#issues", reason: "changed" },
      ]);
      await expect(approveStep(childSession)).resolves.toBe(1);
      await expect(started(childSession)).resolves.toMatchObject({
        args: expect.arrayContaining(["--mcp-config"]) as string[],
      });

      await codeOnBranch({ "tools/issues.mjs": TOOL });
      await bed.module.get(TrustService).revoke(FLOW_BED_ROOT);
      await bed.commands.execute(
        new NextStepCommand({ sessionId: childSession, fromStep: 0 }),
      );
      await sessions.turn(childSession, "on");
      const { args } = await started(childSession);
      expect(args).not.toContain("--mcp-config");
    });

    it("says in the question of the command which files it names that cannot be shown", async () => {
      await fakeMcpOf(bed.module).disk.write(
        { root: FLOW_BED_ROOT, path: ".verdikt/mcp.yaml" },
        "servers:\n  issues:\n    command: ./bin/linked\n    args: [./tools/big.js, ./tools]\n",
      );
      await codeIn(FLOW_BED_ROOT, {
        "bin/linked": {
          kind: "hidden",
          why: "link",
          target: "/opt/linked",
          sha256: "a1",
        },
        "tools/big.js": {
          kind: "hidden",
          why: "too-big",
          target: null,
          sha256: "b2",
        },
      });
      const { questions } = await bed.module
        .get(FlowService)
        .prepare({ ...ISSUES, repoId: bed.repoId });

      expect(questions).toMatchObject([
        {
          script: ".verdikt/mcp.yaml#issues",
          content:
            'command: "./bin/linked"\nargs: ["./tools/big.js","./tools"]\nsecrets: []\nnot shown: ["bin/linked, a symbolic link to /opt/linked, sha256 a1","tools/big.js, over 256 KiB, sha256 b2"]\n',
        },
      ]);
    });
  });

  it("does not start the session of a run stopped while its servers started, and says the session is off", async () => {
    await signedIn();
    await created("/triage the login");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    const admit = gateway.admit.bind(gateway);
    const opened = Promise.withResolvers<void>();
    vi.spyOn(gateway, "admit").mockImplementation(async (input) => {
      await opened.promise;
      return admit(input);
    });

    const starting = started(SESSION_ID).catch((error: unknown) => error);
    await vi.waitFor(() => {
      expect(gateway.admit).toHaveBeenCalledTimes(1);
    });
    const revoke = vi.spyOn(bed.module.get(McpServerService), "revoke");
    const run = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    await bed.commands.execute(new StopRunCommand({ runId: run?.id ?? "" }));
    await vi.waitFor(() => {
      expect(revoke).toHaveBeenCalledWith(SESSION_ID);
    });
    opened.resolve();

    await expect(starting).resolves.toBeInstanceOf(SessionOffException);
    await vi.waitFor(() => {
      expect(gateway.routeOf("fake-step-token-1", "linear")).toBeNull();
    });
  });

  it("fails the step of a server that cannot start, naming it, and its session does not start", async () => {
    await signedIn();
    await created("/triage the login");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    const missing = new Error("spawn linear-mcp ENOENT");
    vi.spyOn(bed.module.get(McpServerService), "grant").mockResolvedValue({
      kind: "failed",
      reason: "The MCP server linear did not start.",
      err: missing,
    });

    await expect(started(SESSION_ID)).rejects.toBe(missing);

    await vi.waitFor(async () => {
      expect((await stepOf())?.status).toBe("failed");
    });
    expect((await stepOf())?.failure).toBe(
      "The MCP server linear did not start.",
    );
  });

  it("gives nothing to the step of a run stopped between the reading of the run and the grant", async () => {
    await signedIn();
    await created("/triage the login");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    const worktrees = bed.module.get(WorktreeService);
    const placeOf = worktrees.placeOf.bind(worktrees);
    vi.spyOn(worktrees, "placeOf").mockImplementationOnce(async (taskId) => {
      const run = await runRow();
      await bed.commands.execute(new StopRunCommand({ runId: run?.id ?? "" }));
      return placeOf(taskId);
    });

    await expect(started(SESSION_ID)).rejects.toBeInstanceOf(
      SessionOffException,
    );

    expect(gateway.routeOf("fake-step-token-1", "linear")).toBeNull();
    expect(bed.module.get(McpServerService).granted(SESSION_ID)).toBe(false);
  });

  it("opens the conversation of a step that ended even when its server cannot start", async () => {
    await launched();
    const run = await runRow();
    await bed.commands.execute(new StopRunCommand({ runId: run?.id ?? "" }));
    await vi.waitFor(() => {
      expect(bed.module.get(McpServerService).granted(SESSION_ID)).toBe(false);
    });
    vi.spyOn(bed.module.get(McpServerService), "grant").mockResolvedValue({
      kind: "failed",
      reason: "The MCP server linear did not start.",
      err: new Error("spawn linear-mcp ENOENT"),
    });
    await sessions.turn(SESSION_ID, "on");

    const again = await started(SESSION_ID);

    expect(again.args).not.toContain("--mcp-config");
    expect((await stepOf())?.status).toBe("canceled");
    expect((await stepOf())?.failure).toBeNull();
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        message: "a step that ended opens without its MCP servers",
      }),
    );
  });

  it("starts no session without the tools of its step while its worktree is not ready", async () => {
    await signedIn();
    await created("/triage the login");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    vi.spyOn(bed.module.get(WorktreeService), "placeOf").mockResolvedValueOnce(
      null,
    );

    await expect(started(SESSION_ID)).rejects.toMatchObject({
      code: "SCRIPT.WORKTREE_NOT_READY",
    });

    expect((await stepOf())?.status).toBe("running");
  });

  it("logs the run whose tools could not be taken back once its step ended", async () => {
    await launched();
    vi.spyOn(bed.module.get(McpServerService), "revoke").mockRejectedValue(
      new Error("the gateway is gone"),
    );

    await bed.commands.execute(
      new NextStepCommand({ sessionId: SESSION_ID, fromStep: 0 }),
    );

    const run = await bed.module
      .get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    await vi.waitFor(() => {
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          level: "error",
          message: "the tools of a step that ended could not be taken back",
          fields: expect.objectContaining({
            runId: run?.id,
            sessionId: SESSION_ID,
          }),
        }),
      );
    });
  });
});
