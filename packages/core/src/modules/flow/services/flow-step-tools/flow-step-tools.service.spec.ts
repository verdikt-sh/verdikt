import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import {
  FlowScriptsNotTrustedException,
  FlowSignInMissingException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { SessionService } from "@repo/core/modules/session/session.service";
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
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  const WATCHED = {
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
      new ListFlowsQuery({ repoId: bed.repoId }),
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
          "Step 1 gives the agent the MCP server jira, which neither .verdikt/mcp.yaml nor the organisation plugin's mcp.yaml declares.",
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
      name: "SENTRY_TOKEN",
      value: "sntrys_planted-token-81",
      flows: null,
    });
    const { questions } = await flows.prepare(watched);
    await flows.trust({ ...watched, questions });
    const refused = await created("/watched").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(FlowSignInMissingException);
    expect(refused).toMatchObject({ metadata: { servers: ["linear"] } });

    await expect(
      flows.signIn({ ...watched, server: "linear" }),
    ).resolves.toMatchObject({ state: "opened" });
    const settled = flows.signInSettled({ ...watched, server: "linear" });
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
      name: "SENTRY_TOKEN",
      value: "sntrys_planted-token-81",
      flows: null,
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
});
