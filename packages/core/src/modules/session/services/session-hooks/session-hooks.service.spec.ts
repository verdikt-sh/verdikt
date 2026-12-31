import { request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

import { ofType } from "@nestjs/cqrs";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { InMemoryConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/in-memory-conversation-store.adapter";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { NodeHttpHookReceiverAdapter } from "@repo/core/modules/session/adapters/hook-receiver/node-http-hook-receiver.adapter";
import { FakeWorkflowRunAdapter } from "@repo/core/modules/session/adapters/workflow-run/fake-workflow-run.adapter";
import { WORKFLOW_RUN_PORT } from "@repo/core/modules/session/adapters/workflow-run/workflow-run.port";
import {
  SESSION_EVENT_REPOSITORY,
  type SessionEventRepositoryPort,
} from "@repo/core/modules/session/database/session-event/session-event.repository.port";
import {
  SESSION_REPOSITORY,
  type SessionRepositoryPort,
} from "@repo/core/modules/session/database/session/session.repository.port";
import { FrictionReportedEvent } from "@repo/core/modules/session/domain/session/friction-reported.event";
import { SessionConversationLeftEvent } from "@repo/core/modules/session/domain/session/session-conversation-left.event";
import { SessionFileWrittenEvent } from "@repo/core/modules/session/domain/session/session-file-written.event";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionPromptSubmittedEvent } from "@repo/core/modules/session/domain/session/session-prompt-submitted.event";
import { SessionReplyEndedEvent } from "@repo/core/modules/session/domain/session/session-reply-ended.event";
import { SessionReplyFailedEvent } from "@repo/core/modules/session/domain/session/session-reply-failed.event";
import { SessionReplyFinishedEvent } from "@repo/core/modules/session/domain/session/session-reply-finished.event";
import { SessionSkillCalledEvent } from "@repo/core/modules/session/domain/session/session-skill-called.event";
import { SessionSubagentEndedEvent } from "@repo/core/modules/session/domain/session/session-subagent-ended.event";
import { WorkflowRunStartedEvent } from "@repo/core/modules/session/domain/session/workflow-run-started.event";
import { SessionEventLogService } from "@repo/core/modules/session/services/session-event-log/session-event-log.service";
import { DEFAULT_REPLY_FINISH_TIMINGS } from "@repo/core/modules/session/services/session-reply-finish/session-reply-finish.config";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import {
  type SessionStart,
  SessionService,
} from "@repo/core/modules/session/session.service";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import {
  bootTaskCreation,
  FAKE_GIT,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const STEP_SESSION = "0190a3c2-7b1e-7c00-9000-000000000002";
const ARRIVAL_SETTLES_MS = 50;

describe("SessionHooksService, with the real receiver", () => {
  let bed: TaskCreationBed;
  let sessions: SessionService;
  let start: SessionStart;

  async function boot(
    receiver: unknown,
    overrides: { provide: symbol; useValue: unknown }[] = [],
  ): Promise<void> {
    bed = await bootTaskCreation({
      overrides: [
        { provide: HOOK_RECEIVER_PORT, useValue: receiver },
        ...overrides,
      ],
    });
    sessions = bed.module.get(SessionService);
    await sessions.create({
      id: SESSION,
      taskId: TASK,
      prompt: "Fix the login",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
  }

  function urlOf(event: string): URL {
    const settings = JSON.parse(
      start.args[start.args.indexOf("--settings") + 1] ?? "",
    ) as { hooks: Record<string, { hooks: { url: string }[] }[]> };
    return new URL(settings.hooks[event]?.[0]?.hooks[0]?.url ?? "");
  }

  function headers(): Record<string, string> {
    return {
      "content-type": "application/json",
      authorization: `Bearer ${start.env.VERDIKT_HOOK_TOKEN ?? ""}`,
    };
  }

  async function post(event: string, body: object = {}): Promise<number> {
    const answer = await fetch(urlOf(event), {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(body),
    });
    return answer.status;
  }

  async function storedStatus(): Promise<string | undefined> {
    const repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    return (await repository.getById(SESSION))?.status;
  }

  async function storedConversationFile(): Promise<string | null | undefined> {
    const repository = bed.module.get<symbol, SessionRepositoryPort>(
      SESSION_REPOSITORY,
    );
    return (await repository.getById(SESSION))?.conversationFile;
  }

  async function recorded(): Promise<object[]> {
    await bed.module.get(SessionEventLogService).beforeApplicationShutdown();
    const events = await bed.module
      .get<symbol, SessionEventRepositoryPort>(SESSION_EVENT_REPOSITORY)
      .findAll();
    return events
      .toSorted((one, other) => one.n - other.n)
      .map(({ event, n, status, conversationId, payload }) => ({
        event,
        n,
        status,
        conversationId,
        payload,
      }));
  }

  async function applied(event: string, body: object): Promise<void> {
    await post(event, body);
    await vi.waitFor(async () => {
      await expect(recorded()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ event })]),
      );
    });
  }

  afterEach(async () => {
    await bed.module.close();
  });

  describe("listening", () => {
    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("changes the stored status on a signed POST", async () => {
      await expect(post("UserPromptSubmit")).resolves.toBe(200);

      await vi.waitFor(async () => {
        await expect(storedStatus()).resolves.toBe("working");
      });
    });

    it("refuses a report signed with the token of an ended claude", async () => {
      const ended = headers();
      await sessions.ended(SESSION, { code: 0, signal: null, error: null });

      const answer = await fetch(urlOf("UserPromptSubmit"), {
        method: "POST",
        headers: ended,
        body: "{}",
      });

      expect(answer.status).toBe(403);
      await expect(storedStatus()).resolves.toBe("idle");
    });

    it("records a report older than one already applied, without changing the status", async () => {
      const slow = request(urlOf("PreToolUse"), {
        method: "POST",
        headers: headers(),
      });
      const answered = new Promise<void>((resolve) => {
        slow.on("response", (response) => {
          response.resume();
          response.on("end", resolve);
        });
      });
      slow.write('{"tool_name":');
      await sleep(ARRIVAL_SETTLES_MS);
      await post("UserPromptSubmit");
      await post("Stop");
      await vi.waitFor(async () => {
        await expect(storedStatus()).resolves.toBe("unread");
      });

      slow.end('"Bash","tool_use_id":"a"}');
      await answered;
      await sleep(ARRIVAL_SETTLES_MS);

      await expect(storedStatus()).resolves.toBe("unread");
      await expect(recorded()).resolves.toEqual([
        {
          event: "PreToolUse",
          n: 1,
          status: "unread",
          conversationId: null,
          payload: { tool_name: "Bash", tool_use_id: "a" },
        },
        expect.objectContaining({ event: "UserPromptSubmit", n: 2 }),
        expect.objectContaining({ event: "Stop", n: 3, status: "unread" }),
      ]);
    });

    it("records each report with the status it led to, and the end of the claude", async () => {
      const conversation = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
      await post("UserPromptSubmit", { session_id: conversation });
      await vi.waitFor(async () => {
        await expect(storedStatus()).resolves.toBe("working");
      });

      await sessions.ended(SESSION, { code: 1, signal: null, error: null });

      await expect(recorded()).resolves.toEqual([
        {
          event: "ProcessExit",
          n: 0,
          status: "failed",
          conversationId: conversation,
          payload: { code: 1, signal: null, error: null },
        },
        {
          event: "UserPromptSubmit",
          n: 1,
          status: "working",
          conversationId: conversation,
          payload: { session_id: conversation },
        },
      ]);
    });

    it("stops admitting reports before the log writes what waits", async () => {
      const receiver = bed.module.get<symbol, NodeHttpHookReceiverAdapter>(
        HOOK_RECEIVER_PORT,
      );
      const closed = vi.spyOn(receiver, "close");
      const flushed = vi.spyOn(
        bed.module.get(SessionEventLogService),
        "beforeApplicationShutdown",
      );

      await bed.module.close();

      expect(closed.mock.invocationCallOrder[0]).toBeLessThan(
        flushed.mock.invocationCallOrder[0] ?? 0,
      );
    });

    it("closes the receiver when the host stops", async () => {
      const url = urlOf("Stop");

      await bed.module.close();
      await boot(new NodeHttpHookReceiverAdapter());

      await expect(
        fetch(url, { method: "POST", headers: headers(), body: "{}" }),
      ).rejects.toThrow("fetch failed");
    });
  });

  describe("the files a session writes", () => {
    const FILE = "/work/platform/docs/rate-limits.md";
    let written: SessionFileWrittenEvent[];

    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      written = [];
      bed.events.pipe(ofType(SessionFileWrittenEvent)).subscribe((event) => {
        written.push(event);
      });
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it.each(["Write", "Edit", "MultiEdit"])(
      "announces the absolute file a %s wrote, with the task of the start",
      async (tool) => {
        await post("PostToolUse", {
          tool_name: tool,
          tool_use_id: "t1",
          tool_input: { file_path: FILE, content: "# Rate limits" },
        });

        await vi.waitFor(() => {
          expect(written).toEqual([
            new SessionFileWrittenEvent(TASK, SESSION, FILE),
          ]);
        });
      },
    );

    it.each([
      {
        kind: "a Read",
        event: "PostToolUse",
        body: { tool_name: "Read", tool_input: { file_path: FILE } },
      },
      {
        kind: "a NotebookEdit",
        event: "PostToolUse",
        body: {
          tool_name: "NotebookEdit",
          tool_input: { file_path: FILE, notebook_path: FILE },
        },
      },
      {
        kind: "a relative path",
        event: "PostToolUse",
        body: { tool_name: "Write", tool_input: { file_path: "docs/a.md" } },
      },
      {
        kind: "a failed Write",
        event: "PostToolUseFailure",
        body: { tool_name: "Write", tool_input: { file_path: FILE } },
      },
      {
        kind: "a Write about to run",
        event: "PreToolUse",
        body: { tool_name: "Write", tool_input: { file_path: FILE } },
      },
      {
        kind: "a malformed input",
        event: "PostToolUse",
        body: { tool_name: "Write", tool_input: { file_path: 42 } },
      },
      {
        kind: "no input",
        event: "PostToolUse",
        body: { tool_name: "Edit" },
      },
    ])("announces no file for $kind", async ({ event, body }) => {
      await applied(event, body);

      expect(written).toEqual([]);
    });
  });

  async function settled(event: string, body: object): Promise<void> {
    await post(event, body);
    await bed.module
      .get(SessionWriteService)
      .run(SESSION, () => Promise.resolve());
  }

  describe("what a session says to the person", () => {
    const { quietMs: QUIET_MS } = DEFAULT_REPLY_FINISH_TIMINGS;
    let finished: SessionReplyFinishedEvent[];
    let needed: SessionInputNeededEvent[];

    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      finished = [];
      needed = [];
      bed.events.pipe(ofType(SessionReplyFinishedEvent)).subscribe((event) => {
        finished.push(event);
      });
      bed.events.pipe(ofType(SessionInputNeededEvent)).subscribe((event) => {
        needed.push(event);
      });
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("says a reply finished, with its last message, once the session went quiet after its Stop", async () => {
      await settled("UserPromptSubmit", {});
      await settled("Stop", { last_assistant_message: "Fixed the login." });

      expect(finished).toEqual([]);
      vi.advanceTimersByTime(QUIET_MS);

      expect(finished).toEqual([
        new SessionReplyFinishedEvent(TASK, SESSION, "Fixed the login."),
      ]);
    });

    it("says a reply finished even when a subagent stops right after its Stop", async () => {
      await settled("UserPromptSubmit", {});
      await post("Stop", { last_assistant_message: "Fixed the login." });
      await settled("SubagentStop", { agent_id: "a1b2c3" });

      expect(finished).toEqual([]);
      vi.advanceTimersByTime(QUIET_MS);

      expect(finished).toEqual([
        new SessionReplyFinishedEvent(TASK, SESSION, "Fixed the login."),
      ]);
    });

    it("says nothing for a Stop a later hook follows at once", async () => {
      await settled("UserPromptSubmit", {});
      await post("Stop", { last_assistant_message: "Done." });
      await settled("UserPromptSubmit", {});
      vi.advanceTimersByTime(QUIET_MS * 3);

      expect(finished).toEqual([]);
    });

    it("says nothing when the person stops the reply with Escape, nor for the idle notification after it (claude-code#71652, cmux#1027)", async () => {
      await settled("UserPromptSubmit", {});
      await settled("PostToolUseFailure", {
        tool_name: "Bash",
        is_interrupt: true,
      });
      await settled("Notification", { notification_type: "idle_prompt" });
      vi.advanceTimersByTime(QUIET_MS * 3);

      expect(finished).toEqual([]);
    });

    it("waits for the later Stop when background tasks still run (claude-code#104047)", async () => {
      await settled("UserPromptSubmit", {});
      await settled("Stop", {
        last_assistant_message: "Started the build.",
        background_tasks: [{ status: "running" }],
      });
      vi.advanceTimersByTime(QUIET_MS * 3);
      expect(finished).toEqual([]);

      await settled("Stop", { last_assistant_message: "The build passed." });

      expect(finished).toEqual([]);
      vi.advanceTimersByTime(QUIET_MS);

      expect(finished).toEqual([
        new SessionReplyFinishedEvent(TASK, SESSION, "The build passed."),
      ]);
    });

    it("says a session needs the person once, with what it asks, when it enters needs-input", async () => {
      await settled("UserPromptSubmit", {});
      await settled("PermissionRequest", {
        tool_name: "Bash",
        tool_input: { command: "pnpm test" },
      });
      await settled("Notification", {
        notification_type: "permission_prompt",
        message: "Claude needs your permission to use Bash",
      });

      expect(needed).toEqual([
        new SessionInputNeededEvent(
          TASK,
          SESSION,
          "permission",
          "Bash: pnpm test",
        ),
      ]);
    });

    it("says nothing again for the statuses it restores when the app starts and the session resumes", async () => {
      await settled("UserPromptSubmit", {});
      await settled("Stop", { last_assistant_message: "Done." });
      vi.advanceTimersByTime(QUIET_MS);
      expect(finished).toHaveLength(1);
      await settled("PermissionRequest", { tool_name: "Bash" });
      expect(needed).toHaveLength(1);

      await sessions.onApplicationBootstrap();
      await sessions.turn(SESSION, "on");
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
      await settled("Notification", { notification_type: "idle_prompt" });
      vi.advanceTimersByTime(QUIET_MS * 3);

      expect(finished).toHaveLength(1);
      expect(needed).toHaveLength(1);
    });

    it("says a session asks a question with the question itself", async () => {
      await settled("UserPromptSubmit", {});
      await settled("PreToolUse", {
        tool_name: "AskUserQuestion",
        tool_use_id: "q1",
        tool_input: { questions: [{ question: "Which database?" }] },
      });

      expect(needed).toEqual([
        new SessionInputNeededEvent(TASK, SESSION, "answer", "Which database?"),
      ]);
    });

    it("keeps needing the person, without saying it again, while a subagent runs a tool during a question", async () => {
      await settled("UserPromptSubmit", {});
      await settled("PreToolUse", {
        tool_name: "AskUserQuestion",
        tool_use_id: "q1",
        tool_input: { questions: [{ question: "Which database?" }] },
      });
      await settled("PreToolUse", {
        tool_name: "Bash",
        tool_use_id: "b1",
        agent_id: "a1b2c3",
      });
      await settled("PermissionRequest", {
        tool_name: "Write",
        agent_id: "a1b2c3",
      });

      await expect(storedStatus()).resolves.toBe("needs-input");
      expect(needed).toHaveLength(1);
    });
  });

  describe("a workflow a session runs", () => {
    const RUN = "wf_9c1d2e3f";
    const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
    const TRANSCRIPT = `/home/fake/.claude/projects/-work-repo/${CONVERSATION}.jsonl`;
    let runs: FakeWorkflowRunAdapter;
    let started: WorkflowRunStartedEvent[];
    let ended: SessionReplyEndedEvent[];

    beforeEach(async () => {
      runs = new FakeWorkflowRunAdapter();
      await boot(new NodeHttpHookReceiverAdapter(), [
        { provide: WORKFLOW_RUN_PORT, useValue: runs },
      ]);
      started = [];
      ended = [];
      bed.events.pipe(ofType(WorkflowRunStartedEvent)).subscribe((event) => {
        started.push(event);
      });
      bed.events.pipe(ofType(SessionReplyEndedEvent)).subscribe((event) => {
        ended.push(event);
      });
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("says which run a Workflow call started", async () => {
      await settled("PostToolUse", {
        tool_name: "Workflow",
        tool_input: { scriptPath: "/data/workflows/1/workflow.js" },
        tool_response: { status: "async_launched", runId: RUN },
      });

      await vi.waitFor(() => {
        expect(started).toEqual([new WorkflowRunStartedEvent(SESSION, RUN)]);
      });
    });

    it("finds the run of a Workflow call whose answer names none, by the copy it ran", async () => {
      const copy = await runs.placeScript({ stepRunId: "1", bytes: "x" });
      runs.write(
        `/home/fake/.claude/projects/-work-repo/${CONVERSATION}/workflows/${RUN}.json`,
        JSON.stringify({ status: "running", scriptPath: copy }),
      );

      await settled("PostToolUse", {
        session_id: CONVERSATION,
        transcript_path: TRANSCRIPT,
        tool_name: "Workflow",
        tool_input: { scriptPath: copy },
        tool_response: { status: "async_launched" },
      });

      await vi.waitFor(() => {
        expect(started).toEqual([new WorkflowRunStartedEvent(SESSION, RUN)]);
      });
    });

    it("does not end the reply on a Stop while the workflow still runs, and ends it on the Stop after", async () => {
      await settled("Stop", {
        last_assistant_message: "The workflow runs.",
        background_tasks: [{ type: "local_workflow", status: "running" }],
      });
      expect(ended).toEqual([]);

      await settled("Stop", { last_assistant_message: "Done." });

      await vi.waitFor(() => {
        expect(ended.map((event) => event.lastAssistantMessage)).toEqual([
          "Done.",
        ]);
      });
    });
  });

  describe("the prompts a session is given", () => {
    let submitted: SessionPromptSubmittedEvent[];

    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await sessions.startStep(SESSION, {
        sessionId: STEP_SESSION,
        step: {
          seq: 1,
          title: null,
          prompt: "/review",
          agent: "claude",
          model: "sonnet",
          effort: "low",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
        },
      });
      submitted = [];
      bed.events
        .pipe(ofType(SessionPromptSubmittedEvent))
        .subscribe((event) => {
          submitted.push(event);
        });
      await sessions.start({ sessionId: STEP_SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("says a prompt was submitted in a step's session, with the step", async () => {
      await post("UserPromptSubmit", { prompt: "/review" });

      await vi.waitFor(() => {
        expect(submitted).toEqual([
          new SessionPromptSubmittedEvent(TASK, STEP_SESSION, 1),
        ]);
      });
    });

    it("says a step's reply failed when the session stops on an error", async () => {
      const failed: SessionReplyFailedEvent[] = [];
      bed.events.pipe(ofType(SessionReplyFailedEvent)).subscribe((event) => {
        failed.push(event);
      });

      await post("StopFailure");
      await post("StopFailure", {
        error: "authentication_failed",
        last_assistant_message: "Not logged in · Please run /login",
      });

      await vi.waitFor(() => {
        expect(failed).toEqual([
          new SessionReplyFailedEvent(TASK, STEP_SESSION, 1, null),
          new SessionReplyFailedEvent(TASK, STEP_SESSION, 1, "/login"),
        ]);
      });
    });

    it("says nothing for a prompt reported after a later hook", async () => {
      const slow = request(urlOf("UserPromptSubmit"), {
        method: "POST",
        headers: headers(),
      });
      const answered = new Promise<void>((resolve) => {
        slow.on("response", (response) => {
          response.resume();
          response.on("end", resolve);
        });
      });
      slow.write('{"prompt":');
      await sleep(ARRIVAL_SETTLES_MS);
      await post("Stop");
      await bed.module
        .get(SessionWriteService)
        .run(STEP_SESSION, () => Promise.resolve());

      slow.end('"/review"}');
      await answered;
      await bed.module
        .get(SessionWriteService)
        .run(STEP_SESSION, () => Promise.resolve());

      expect(submitted).toEqual([]);
    });
  });

  describe("the skills a session calls", () => {
    const CONVERSATION = "401cbf4b-03df-48ae-84af-625937e0eec1";
    const STEP_PROMPT = "a14ae62f-be25-4519-bf91-505f279f60ca";
    const LATER_PROMPT = "7486d141-b3ee-4f50-8d09-ef94310dcf6a";
    const COMMON = {
      session_id: CONVERSATION,
      cwd: "/work/app",
      permission_mode: "default",
    };
    const submitted = (promptId: string, prompt: string): object => ({
      ...COMMON,
      prompt_id: promptId,
      hook_event_name: "UserPromptSubmit",
      prompt,
    });
    const expanded = ({
      promptId,
      commandName,
      commandSource = "projectSettings",
    }: {
      promptId: string;
      commandName: string;
      commandSource?: string;
    }): object => ({
      ...COMMON,
      prompt_id: promptId,
      hook_event_name: "UserPromptExpansion",
      expansion_type: "slash_command",
      command_name: commandName,
      command_args: "",
      command_source: commandSource,
      prompt: `/${commandName}`,
    });
    const skillTool = (skill: string, effort: string | null): object => ({
      ...COMMON,
      prompt_id: LATER_PROMPT,
      ...(effort === null ? {} : { effort: { level: effort } }),
      hook_event_name: "PreToolUse",
      tool_name: "Skill",
      tool_input: { skill },
      tool_use_id: "toolu_01Xuh7CgxU4CD39PMarYbuJu",
    });
    const modelSwitch = {
      ...COMMON,
      prompt_id: LATER_PROMPT,
      hook_event_name: "PostModelSwitch",
      from_model: "claude-opus-5-5",
      to_model: "claude-sonnet-5-5",
      requested_model: "sonnet",
      source: "command",
    };
    let called: SessionSkillCalledEvent[];

    async function started(sessionId = SESSION): Promise<void> {
      called = [];
      bed.events.pipe(ofType(SessionSkillCalledEvent)).subscribe((event) => {
        called.push(event);
      });
      await sessions.start({ sessionId }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    }

    function call(
      props: Partial<SessionSkillCalledEvent["props"]>,
    ): SessionSkillCalledEvent["props"] {
      return {
        taskId: TASK,
        sessionId: SESSION,
        conversationId: CONVERSATION,
        skill: "zebra-note",
        level: null,
        caller: "person",
        stepIndex: null,
        model: "opus",
        effort: "high",
        at: expect.any(Date) as Date,
        ...props,
      };
    }

    it("says the person called the skill they typed, once its prompt expands", async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await started();

      await post("UserPromptSubmit", submitted(LATER_PROMPT, "/zebra-note"));
      await post(
        "UserPromptExpansion",
        expanded({ promptId: LATER_PROMPT, commandName: "zebra-note" }),
      );

      await vi.waitFor(() => {
        expect(called.map((event) => event.props)).toEqual([call({})]);
      });
    });

    it("says the agent called the skill it ran through the Skill tool, with the effort of the report", async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await started();

      await post("PreToolUse", skillTool("zebra-note", "medium"));
      await post("PostToolUse", {
        ...skillTool("zebra-note", "medium"),
        hook_event_name: "PostToolUse",
      });

      await vi.waitFor(() => {
        expect(called.map((event) => event.props)).toEqual([
          call({ caller: "agent", effort: "medium" }),
        ]);
      });
    });

    it("says a step's flow called the skill of the step's prompt, and the person the next one", async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await sessions.startStep(SESSION, {
        sessionId: STEP_SESSION,
        step: {
          seq: 1,
          title: null,
          prompt: "/review",
          agent: "claude",
          model: "sonnet",
          effort: "low",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
        },
      });
      await started(STEP_SESSION);

      await post("UserPromptSubmit", submitted(STEP_PROMPT, "/review"));
      await post(
        "UserPromptExpansion",
        expanded({ promptId: STEP_PROMPT, commandName: "review" }),
      );
      await post("UserPromptSubmit", submitted(LATER_PROMPT, "/review"));
      await post(
        "UserPromptExpansion",
        expanded({ promptId: LATER_PROMPT, commandName: "review" }),
      );

      await vi.waitFor(() => {
        expect(called.map((event) => event.props)).toEqual([
          call({
            sessionId: STEP_SESSION,
            skill: "review",
            caller: "flow",
            stepIndex: 1,
            model: "sonnet",
            effort: "low",
          }),
          call({
            sessionId: STEP_SESSION,
            skill: "review",
            caller: "person",
            stepIndex: 1,
            model: "sonnet",
            effort: "low",
          }),
        ]);
      });
    });

    it("says the person called the skill they typed in a step's session turned off then on, whose step prompt was already played", async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await sessions.startStep(SESSION, {
        sessionId: STEP_SESSION,
        step: {
          seq: 1,
          title: null,
          prompt: "/review",
          agent: "claude",
          model: "sonnet",
          effort: "low",
          instruction: null,
          conversation: { kind: "new" },
          environment: {},
        },
      });
      await started(STEP_SESSION);
      await sessions.turn(STEP_SESSION, "off");
      await sessions.turn(STEP_SESSION, "on");
      await started(STEP_SESSION);
      called = [];

      await post("UserPromptSubmit", submitted(LATER_PROMPT, "/zebra-note"));
      await post(
        "UserPromptExpansion",
        expanded({ promptId: LATER_PROMPT, commandName: "zebra-note" }),
      );

      await vi.waitFor(() => {
        expect(called.length).toBeGreaterThan(0);
      });
      expect(new Set(called.map(({ props }) => props.caller))).toEqual(
        new Set(["person"]),
      );
    });

    it("gives the calls after a model switch the model the person asked for", async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await started();

      await post("PostModelSwitch", modelSwitch);
      await post("PreToolUse", skillTool("zebra-note", null));

      await vi.waitFor(() => {
        expect(called.map((event) => event.props)).toEqual([
          call({ caller: "agent", model: "sonnet" }),
        ]);
      });
    });

    it("takes the switched model's id when the report does not say which was asked for", async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await started();

      await post("PostModelSwitch", {
        ...modelSwitch,
        requested_model: null,
      });
      await post("PreToolUse", skillTool("zebra-note", null));

      await vi.waitFor(() => {
        expect(called.map((event) => event.props)).toEqual([
          call({ caller: "agent", model: "claude-sonnet-5-5" }),
        ]);
      });
    });

    it("says nothing for a built-in command, another tool, or a body it cannot read", async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await started();

      await post(
        "UserPromptExpansion",
        expanded({
          promptId: LATER_PROMPT,
          commandName: "model",
          commandSource: "builtin",
        }),
      );
      await post("PreToolUse", {
        ...skillTool("zebra-note", null),
        tool_name: "Read",
      });
      await post("UserPromptExpansion", { command_name: 7 });
      await post("PreToolUse", skillTool("zebra-note", null));

      await vi.waitFor(() => {
        expect(called.map((event) => event.props)).toEqual([
          call({ caller: "agent" }),
        ]);
      });
    });
  });

  describe("following the conversation", () => {
    const conversation = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
    const file = `/home/fake/.claude/projects/-work-repo/${conversation}.jsonl`;
    let store: InMemoryConversationStoreAdapter;

    beforeEach(async () => {
      store = new InMemoryConversationStoreAdapter();
      store.write(file, '{"type":"user"}\n');
      const shell = new FakeShellEnvironmentAdapter();
      shell.launchEnv = {
        PATH: FAKE_GIT.slice(0, -"/git".length),
        HOME: "/home/fake",
      };
      await boot(new NodeHttpHookReceiverAdapter(), [
        { provide: CONVERSATION_STORE_PORT, useValue: store },
        { provide: SHELL_ENVIRONMENT_PORT, useValue: shell },
      ]);
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("keeps where a fresh report says the conversation is, without copying it yet", async () => {
      await post("UserPromptSubmit", {
        session_id: conversation,
        transcript_path: file,
      });

      await vi.waitFor(async () => {
        await expect(storedConversationFile()).resolves.toBe(file);
      });
      expect(store.kept).toEqual([]);
    });

    it("copies the conversation when a reply ends", async () => {
      await post("Stop", { session_id: conversation, transcript_path: file });

      await vi.waitFor(() => {
        expect(store.kept).toEqual([SESSION]);
      });
      await expect(storedConversationFile()).resolves.toBe(file);
    });

    it("says which conversation a session left with /clear, and nothing for the one it starts with", async () => {
      const moved = "9d2c1b0a-1111-4222-8333-444455556666";
      const left: SessionConversationLeftEvent[] = [];
      bed.events
        .pipe(ofType(SessionConversationLeftEvent))
        .subscribe((event) => left.push(event));
      await post("UserPromptSubmit", {
        session_id: conversation,
        transcript_path: file,
      });
      await vi.waitFor(async () => {
        await expect(storedConversationFile()).resolves.toBe(file);
      });
      expect(left).toEqual([]);

      await post("UserPromptSubmit", {
        session_id: moved,
        transcript_path: `/home/fake/.claude/projects/-work-repo/${moved}.jsonl`,
      });

      await vi.waitFor(() => {
        expect(left).toEqual([
          new SessionConversationLeftEvent(TASK, SESSION, conversation, file),
        ]);
      });
    });

    it("says a subagent of a session ended", async () => {
      const ended: SessionSubagentEndedEvent[] = [];
      bed.events
        .pipe(ofType(SessionSubagentEndedEvent))
        .subscribe((event) => ended.push(event));

      await post("SubagentStop", { session_id: conversation, agent_id: "a1" });

      await vi.waitFor(() => {
        expect(ended).toEqual([new SessionSubagentEndedEvent(TASK, SESSION)]);
      });
    });

    it("lets go of the file of a conversation Claude Code moved away from, even when the new file is not accepted", async () => {
      const moved = "9d2c1b0a-1111-4222-8333-444455556666";
      await post("UserPromptSubmit", {
        session_id: conversation,
        transcript_path: file,
      });
      await vi.waitFor(async () => {
        await expect(storedConversationFile()).resolves.toBe(file);
      });

      await post("UserPromptSubmit", {
        session_id: moved,
        transcript_path: `/tmp/${moved}.jsonl`,
      });

      await vi.waitFor(async () => {
        await expect(storedConversationFile()).resolves.toBeNull();
      });
    });
  });

  async function report(
    text: string,
    token: string = start.env.VERDIKT_HOOK_TOKEN ?? "",
  ): Promise<{ status: number; message: string }> {
    const answer = await fetch(`${start.env.VERDIKT_HOOK_URL ?? ""}/friction`, {
      method: "POST",
      headers: {
        "content-type": "text/plain; charset=utf-8",
        authorization: `Bearer ${token}`,
      },
      body: text,
    });
    return { status: answer.status, message: await answer.text() };
  }

  async function askDiagnostics(
    token: string,
  ): Promise<{ status: number; text: string }> {
    const answer = await fetch(
      `${start.env.VERDIKT_HOOK_URL ?? ""}/diagnostics`,
      {
        method: "POST",
        headers: {
          "content-type": "text/plain; charset=utf-8",
          authorization: `Bearer ${token}`,
        },
      },
    );
    return { status: answer.status, text: await answer.text() };
  }

  describe("the diagnostics the agent asks for", () => {
    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("answers those of its own session, to its token only", async () => {
      sessions.answerHooksWith({
        diagnostics: (sessionId) =>
          Promise.resolve(`diagnostics of ${sessionId}`),
      });

      await expect(
        askDiagnostics(start.env.VERDIKT_HOOK_TOKEN ?? ""),
      ).resolves.toEqual({
        status: 200,
        text: `diagnostics of ${SESSION}`,
      });
      await expect(askDiagnostics("unknown")).resolves.toMatchObject({
        status: 403,
      });
    });

    it("says in the log why it could not gather them", async () => {
      const error = new Error("no table");
      sessions.answerHooksWith({ diagnostics: () => Promise.reject(error) });

      await expect(
        askDiagnostics(start.env.VERDIKT_HOOK_TOKEN ?? ""),
      ).resolves.toMatchObject({ status: 500 });
      expect(bed.logger.entries).toContainEqual(
        expect.objectContaining({
          level: "error",
          message: "the diagnostics an agent asked for could not be gathered",
          fields: expect.objectContaining({ sessionId: SESSION, err: error }),
        }),
      );
    });

    it("answers none while nothing can gather them", async () => {
      await expect(
        askDiagnostics(start.env.VERDIKT_HOOK_TOKEN ?? ""),
      ).resolves.toMatchObject({ status: 403 });
    });
  });

  describe("a friction the agent reports", () => {
    let frictions: FrictionReportedEvent[];

    beforeEach(async () => {
      await boot(new NodeHttpHookReceiverAdapter());
      frictions = [];
      bed.events.pipe(ofType(FrictionReportedEvent)).subscribe((event) => {
        frictions.push(event);
      });
      await sessions.start({ sessionId: SESSION }, (given) => {
        start = given;
        return Promise.resolve(null);
      });
    });

    it("gives the session the receiver's address beside its token", () => {
      expect(start.env.VERDIKT_HOOK_URL).toMatch(
        /^http:\/\/127\.0\.0\.1:\d+$/u,
      );
      expect(start.env.VERDIKT_HOOK_TOKEN).toEqual(expect.any(String));
    });

    it("publishes the sentence with the task, the session, the model and the Claude Code version the session started with", async () => {
      await expect(
        report("  pnpm test:one ignores the file filter\n"),
      ).resolves.toEqual({
        status: 204,
        message: "",
      });

      expect(frictions.map(({ friction }) => friction)).toEqual([
        {
          taskId: TASK,
          sessionId: SESSION,
          sentence: "pnpm test:one ignores the file filter",
          reportedAt: bed.clock.now(),
          model: "opus",
          agent: "claude",
          agentVersion: "2.4.1",
        },
      ]);
    });

    it("refuses an empty sentence with a message for the agent, and publishes nothing", async () => {
      await expect(report(" ")).resolves.toEqual({
        status: 400,
        message: "Write the friction in one sentence.",
      });
      expect(frictions).toEqual([]);
    });

    it("refuses a session's 21st friction within an hour with 429, and takes one again an hour after the first", async () => {
      for (let index = 0; index < 20; index += 1) {
        await expect(report(`slow ${String(index)}`)).resolves.toMatchObject({
          status: 204,
        });
      }

      await expect(report("one too many")).resolves.toEqual({
        status: 429,
        message:
          "This session already reported 20 frictions in the last hour: report this one later.",
      });
      bed.clock.advance(60 * 60 * 1000);
      await expect(report("later")).resolves.toMatchObject({ status: 204 });
      expect(frictions).toHaveLength(21);
    });

    it("refuses the friction of a claude that ended", async () => {
      const token = start.env.VERDIKT_HOOK_TOKEN ?? "";
      await sessions.ended(SESSION, { code: 0, signal: null, error: null });

      await expect(report("slow", token)).resolves.toMatchObject({
        status: 403,
      });
      expect(frictions).toEqual([]);
    });
  });

  it("starts a session without hooks when the receiver cannot listen", async () => {
    const broken = new NodeHttpHookReceiverAdapter();
    vi.spyOn(broken, "listen").mockRejectedValue(new Error("EADDRINUSE"));
    await boot(broken);

    await sessions.start({ sessionId: SESSION }, (given) => {
      start = given;
      return Promise.resolve(null);
    });

    expect(start.args).not.toContain("--settings");
    expect(start.env).toEqual({});
    expect(bed.logger.messages("warn")).toContain(
      "the hook receiver could not listen",
    );
  });
});
