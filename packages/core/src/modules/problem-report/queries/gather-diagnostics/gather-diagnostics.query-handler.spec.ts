import { readFile } from "node:fs/promises";

import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import type {
  DiagnosticFilePort,
  DiagnosticLog,
} from "@repo/core/modules/problem-report/adapters/diagnostic-file/diagnostic-file.port";
import { DIAGNOSTIC_FILE_PORT } from "@repo/core/modules/problem-report/adapters/diagnostic-file/diagnostic-file.port";
import { FakeDiagnosticFileAdapter } from "@repo/core/modules/problem-report/adapters/diagnostic-file/fake-diagnostic-file.adapter";
import { SCREENS } from "@repo/core/modules/problem-report/domain/diagnostics/screens.catalog";
import { CoreProblemReportModule } from "@repo/core/modules/problem-report/problem-report.module";
import type {
  Diagnostics,
  DiagnosticsRequest,
} from "@repo/core/modules/problem-report/problem-report.service";
import { GatherDiagnosticsQuery } from "@repo/core/modules/problem-report/queries/gather-diagnostics/gather-diagnostics.query";
import {
  type ServerConnection,
  ServerService,
} from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { CoreSystemModule } from "@repo/core/modules/system/system.module";
import { SystemService } from "@repo/core/modules/system/system.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { writeSessionEvent } from "@repo/core/test-utils/session-event-testing";
import {
  bootTaskCreation,
  createTaskInRepo,
  FAKE_GIT,
  firstSessionIdOf,
  type TaskCreationBed,
  type TaskCreationBedOptions,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION_ID = firstSessionIdOf(TASK_ID);
const ROOT = "/Users/alex/code/platform";
const PROMPT =
  "Rewrite the payroll importer\nand keep the secret formula quiet";
const REQUEST_ID = "0190a3c2-7b1e-7c00-8000-0000000000aa";
const LISTED = "host ready";
const ENV_VALUE = "the-value-nobody-should-read";
const AT = new Date("2026-12-05T09:12:03.120Z");

const CONNECTION: ServerConnection = {
  orgId: "org-1",
  session: {
    origin: "https://verdikt.example.com",
    token: "token",
    email: "zoe@example.com",
    organisation: "Contoso",
    host: "verdikt.example.com",
    organisationId: "org-1",
    memberId: "member-1",
    role: "member",
    documents: null,
  },
  link: "unreachable",
  incompatibility: null,
};

const REQUEST: DiagnosticsRequest = {
  sessionId: SESSION_ID,
  failure: null,
  screen: "/tasks/$taskId",
};

function line(seconds: number, fields: Record<string, unknown>): string {
  return JSON.stringify({
    level: "info",
    time: new Date(AT.getTime() + seconds * 1000).toISOString(),
    service: "host",
    run: "run-1",
    msg: LISTED,
    ...fields,
  });
}

function filesWith(
  logs: Partial<Record<DiagnosticLog, string[]>>,
): FakeDiagnosticFileAdapter {
  const files = new FakeDiagnosticFileAdapter();
  files.logs.set("main", logs.main ?? []);
  files.logs.set("host", logs.host ?? []);
  return files;
}

describe("GatherDiagnosticsQueryHandler", () => {
  let bed: TaskCreationBed;

  async function boot({
    files = new FakeDiagnosticFileAdapter(),
    env = { VERDIKT_LOGS_DIR: "/logs" },
  }: Pick<TaskCreationBedOptions, "env"> & {
    files?: DiagnosticFilePort;
  } = {}): Promise<void> {
    const shell = new FakeShellEnvironmentAdapter();
    shell.launchEnv = {
      PATH: FAKE_GIT.slice(0, -"/git".length),
      CLAUDE_CONFIG_DIR: ENV_VALUE,
      ORCA_TOKEN: ENV_VALUE,
      GITHUB_TOKEN: ENV_VALUE,
    };
    bed = await bootTaskCreation({
      env: {
        VERDIKT_APP_VERSION: "0.3.0",
        VERDIKT_APP_CHANNEL: "beta",
        ...env,
      },
      imports: [CoreSystemModule, CoreProblemReportModule],
      overrides: [
        { provide: DIAGNOSTIC_FILE_PORT, useValue: files },
        { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      ],
    });
  }

  async function startTask(): Promise<void> {
    await createTaskInRepo(bed, {
      taskId: TASK_ID,
      prompt: PROMPT,
      root: ROOT,
      originUrl: "git@github.com:northwind/platform.git",
    });
  }

  function gather(
    changes: Partial<DiagnosticsRequest> = {},
  ): Promise<Diagnostics> {
    return bed.queries.execute(
      new GatherDiagnosticsQuery({ ...REQUEST, ...changes }),
    );
  }

  afterEach(async () => {
    await bed.module.close();
  });

  it("tells the versions, the screen and what the app did, in a block ready to paste", async () => {
    await boot({
      files: filesWith({
        main: [
          line(0, {
            service: "main",
            msg: "activity",
            kind: "screen",
            name: "/tasks/$taskId",
          }),
        ],
        host: [line(1, {})],
      }),
    });

    const { text } = await gather();

    expect(text).toContain("Verdikt: 0.3.0 (beta)");
    expect(text).toContain("Operating system: macOS 15.1");
    expect(text).toContain("Machine: Fake M1, 8 cores, 16 GB");
    expect(text).toContain("Claude Code: 2.4.1");
    expect(text).toContain("Server: not connected");
    expect(text).toContain("Screen:\n  /tasks/$taskId\n");
    expect(text).toContain(
      "Recent actions:\n  2026-12-05T09:12:03.120Z screen /tasks/$taskId\n",
    );
    expect(text).toContain(
      "Logs:\n  2026-12-05T09:12:04.120Z info host host ready\n",
    );
  });

  it("carries no prompt and no environment value, though every source holds some", async () => {
    const files = filesWith({
      main: [line(0, { service: "main", msg: `started: ${PROMPT}` })],
      host: [
        line(1, { msg: "Rewrite the payroll importer" }),
        line(2, {
          level: "error",
          err: {
            type: "Error",
            message: "bad input: and keep the secret formula quiet",
          },
        }),
        line(3, { level: "error", msg: "gh did not start" }),
      ],
    });
    await boot({ files });
    await startTask();
    const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
    files.environments.set(place?.path ?? "", ["PROJECT_FLAG"]);
    await writeSessionEvent(bed.module, {
      sessionId: SESSION_ID,
      conversationId: null,
      n: 1,
      event: "UserPromptSubmit",
      status: "working",
      body: { prompt: PROMPT, env: ENV_VALUE },
      bytes: null,
      at: AT,
    });

    const { text } = await gather();

    expect(text).toContain("2026-12-05T09:12:03.120Z UserPromptSubmit working");
    expect(text).toContain("CLAUDE_CONFIG_DIR");
    expect(text).toContain("ORCA_TOKEN");
    expect(text).toContain("PROJECT_FLAG");
    expect(text).not.toContain("GITHUB_TOKEN");
    expect(text).toContain("error host gh did not start");
    expect(text).not.toContain(ENV_VALUE);
    expect(text).not.toContain("payroll");
    expect(text).not.toContain("formula");
  });

  it("hides what it knows of the user, wherever it stands, and says what it hid", async () => {
    const files = new FakeDiagnosticFileAdapter();
    await boot({ files });
    await startTask();
    const place = await bed.module.get(WorktreeService).placeOf(TASK_ID);
    files.environments.set(place?.path ?? "", ["NORTHWIND_FLAG"]);
    vi.spyOn(bed.module.get(SystemService), "machine").mockReturnValue({
      ...bed.module.get(SystemService).machine(),
      chip: "Alex Martin's alexs-mbp.corp.example.com in /opt/My Disk/x",
    });

    const { text, hidden } = await gather();

    expect(text).not.toMatch(/alex|northwind|My Disk|example/iu);
    expect(text).toContain("[remote]_FLAG");
    expect(hidden).toContainEqual({
      kind: "device",
      value: "alexs-mbp.corp.example.com",
    });
  });

  it.each([
    ["a message", { msg: PROMPT }],
    ["the start of a message", { msg: `rpc call failed: ${PROMPT}` }],
    ["the words of an error", { err: { type: "Error", message: PROMPT } }],
    ["the type of an error", { err: { type: PROMPT } }],
    ["the code of an error", { err: { type: "Error", code: PROMPT } }],
    ["a procedure", { procedure: PROMPT }],
    ["a request id", { requestId: PROMPT }],
    ["a service", { service: PROMPT }],
    ["a level", { level: PROMPT }],
    ["a date", { time: PROMPT }],
    ["an unknown kind of action", { msg: "activity", kind: PROMPT, name: "x" }],
    ["a screen", { msg: "activity", kind: "screen", name: PROMPT }],
    ["an action", { msg: "activity", kind: "action", name: PROMPT }],
    ["a shortcut", { msg: "activity", kind: "shortcut", name: PROMPT }],
    ["a command", { msg: "activity", kind: "command", name: PROMPT }],
    ["the output of a child process", { stderr: PROMPT, output: PROMPT }],
  ])("lets no prompt out through %s of the log", async (_where, fields) => {
    await boot({
      files: filesWith({ main: [line(0, fields)], host: [line(0, fields)] }),
    });

    const { text } = await gather();

    expect(text).not.toMatch(/payroll|formula|rewrite/iu);
  });

  it.each(["/Users/x/repo", "/tasks/acme", "my private words"])(
    "takes %s from the page for no screen, code, id nor date",
    async (name) => {
      await boot();

      const { text } = await gather({
        screen: name,
        failure: { code: name, requestId: name, procedure: name, at: name },
      });

      expect(text).toContain(
        "Screen:\n  unknown\n  Failed: unknown at=unknown procedure=unknown request=unknown\n",
      );
    },
  );

  it("knows every screen of the app", async () => {
    const tree = await readFile(
      new URL(
        "../../../../../../../apps/web/src/routeTree.gen.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const routes =
      /interface FileRoutesByFullPath \{([^}]*)\}/u.exec(tree)?.[1] ?? "";
    const screens = [...routes.matchAll(/'([^']+)'/gu)].map(
      ([, screen = ""]) => screen,
    );

    expect(screens).toContain("/tasks/$taskId/sessions/$sessionId");
    expect([...SCREENS]).toEqual(expect.arrayContaining(screens));
  });

  it("names the variables the session on screen was given", async () => {
    await boot();
    await startTask();
    vi.spyOn(
      bed.module.get(SessionService),
      "environmentNamesOf",
    ).mockReturnValue(["VERDIKT_HOOK_TOKEN", "CLAUDE_CODE_X", "HOME"]);

    expect((await gather()).text).toContain(
      "Environment:\n  CLAUDE_CODE_X\n  VERDIKT_HOOK_TOKEN\n",
    );
  });

  it("shows a version only when it looks like one", async () => {
    await boot();
    vi.spyOn(bed.module.get(ClaudeCodeService), "find").mockResolvedValue({
      path: "/bin/claude",
      version: "2.4.1\npayroll",
    });
    const server = bed.module.get(ServerService);
    vi.spyOn(server, "connections").mockResolvedValue([CONNECTION]);
    vi.spyOn(server, "namesToHide").mockResolvedValue(["Zoe Lane"]);
    vi.spyOn(server, "releaseOf").mockReturnValue("0.2.0 payroll");

    const { text } = await gather();

    expect(text).toContain(
      "Claude Code: unknown\n  Codex: not found\n  Grok: not found\n  Server: unknown\n",
    );
    expect(text).not.toContain("payroll");
  });

  it("puts the lines of the failed request first, then the errors, newest first", async () => {
    await boot({
      files: filesWith({
        host: [
          line(0, {
            requestId: REQUEST_ID,
            procedure: "task.list",
            msg: "rpc call failed",
          }),
          line(1, { level: "warn", msg: "process input failed" }),
          line(2, { level: "error", msg: "process scan failed" }),
          line(3, { msg: "update download failed" }),
        ],
      }),
    });

    const { text } = await gather({
      failure: {
        code: "TASK_LOST",
        requestId: REQUEST_ID,
        procedure: "task.list",
        at: AT.toISOString(),
      },
    });

    expect(text).toContain(
      `Failed: TASK_LOST at=2026-12-05T09:12:03.120Z procedure=task.list request=${REQUEST_ID}`,
    );
    const order = [
      "rpc call failed",
      "process scan failed",
      "process input failed",
      "update download failed",
    ].map((message) => text.indexOf(message));
    expect(order).toEqual(order.toSorted((one, other) => one - other));
    expect(order).not.toContain(-1);
  });

  it("skips a log line it cannot understand and shows no text of an error", async () => {
    await boot({
      files: filesWith({
        host: [
          "not json",
          "{}",
          line(0, {
            level: "error",
            msg: "rpc call failed",
            err: { type: "Error", code: "E_BROKE", message: "one\ntwo" },
          }),
        ],
      }),
    });

    const { text } = await gather();

    expect(text).toContain("error host rpc call failed | Error E_BROKE\n");
    expect(text).not.toMatch(/E_BROKE one|two/u);
    expect(text).not.toContain("not json");
  });

  it("takes no free text from the page in place of a name", async () => {
    await boot();

    const { text } = await gather({
      screen: "my private screen",
      failure: {
        code: "fix my payroll",
        requestId: "an id",
        procedure: "a procedure",
        at: "yesterday evening",
      },
    });

    expect(text).toContain(
      "Screen:\n  unknown\n  Failed: unknown at=unknown procedure=unknown request=unknown\n",
    );
  });

  it("says the logs are not available when the app keeps none", async () => {
    await boot({ env: {} });

    const { text } = await gather();

    expect(text).toContain("Logs: not available");
    expect(text).toContain("Recent actions: not available");
  });

  it("tells the recent actions nowhere once the user stopped attaching them", async () => {
    await boot({
      files: filesWith({
        main: [
          line(0, { msg: "activity", kind: "action", name: "task.create" }),
        ],
      }),
    });
    expect((await gather()).text).toContain("task.create");

    await bed.module.get(PreferenceService).set("reportAttachesActions", false);

    const { text } = await gather();
    expect(text).not.toContain("Recent actions");
    expect(text).not.toContain("task.create");
  });

  it("tells apart no session on screen, one with no event yet, and one it cannot find", async () => {
    await boot();
    await startTask();

    expect((await gather({ sessionId: null })).text).toContain(
      "Session: none on screen\n",
    );
    vi.spyOn(bed.module.get(SessionService), "eventsOf").mockResolvedValue([]);
    expect((await gather()).text).toContain("Session: no event received yet\n");
    expect(
      (await gather({ sessionId: "0190a3c2-7b1e-7c00-8000-00000000dead" }))
        .text,
    ).toContain("Session: not available\n");
  });

  describe("when a source fails", () => {
    const SECTIONS = {
      Versions: () =>
        vi
          .spyOn(bed.module.get(SystemService), "machine")
          .mockImplementation(() => {
            throw new Error("no machine");
          }),
      Session: () =>
        vi
          .spyOn(bed.module.get(SessionService), "eventsOf")
          .mockRejectedValue(new Error("no events")),
      Environment: () =>
        vi
          .spyOn(bed.module.get(WorktreeService), "placeOf")
          .mockRejectedValue(new Error("no worktree")),
      Logs: () =>
        vi
          .spyOn(
            bed.module.get<symbol, DiagnosticFilePort>(DIAGNOSTIC_FILE_PORT),
            "tail",
          )
          .mockRejectedValue(new Error("no log")),
    };

    it.each(Object.entries(SECTIONS))(
      "says only %s is not available",
      async (title, breakSource) => {
        await boot();
        await startTask();
        breakSource();

        const { text } = await gather();

        expect(
          Object.keys(SECTIONS).filter((section) =>
            text.includes(`${section}: not available`),
          ),
        ).toEqual([title]);
      },
    );

    it("says in the log which source failed, Claude Code included", async () => {
      await boot();
      vi.spyOn(bed.module.get(ClaudeCodeService), "find").mockRejectedValue(
        new Error("no claude"),
      );

      const { text } = await gather();

      expect(text).toContain("Claude Code: not available");
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          level: "warn",
          message: "a section of the diagnostics could not be gathered",
          fields: expect.objectContaining({ section: "Claude Code" }),
        }),
      );
    });

    it("copies nothing when it cannot tell what to hide", async () => {
      await boot();
      vi.spyOn(bed.module.get(ServerService), "connections").mockRejectedValue(
        new Error("no server"),
      );

      await expect(gather()).rejects.toThrow("no server");
    });
  });
});
