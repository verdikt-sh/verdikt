import { existsSync } from "node:fs";
import { mkdir, readFile, rm, utimes } from "node:fs/promises";
import { join } from "node:path";

import { oneSpace } from "@repo/core/libs/space/space-read";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { SessionProgramEndedEvent } from "@repo/core/modules/session/domain/session/session-program-ended.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import type { AnswerToolQuestionProps } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.command";
import type { AnswerToolQuestionResponseDto } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.response.dto";
import {
  type ToolCaller,
  type ToolCallRules,
  USUAL_RULES,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolCallDetailResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import type { ToolQuestionResponseDto } from "@repo/core/modules/tool/mappers/tool-question.response.dto";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootRealTools,
  type RealToolBed,
  realToolsFolder,
} from "@repo/core/test-utils/real-tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-0000000000cc";
const SESSION = "0190a3c2-7b1e-7c00-8000-0000000000dd";
const RUN = "0190a3c2-7b1e-7c00-8000-0000000000ee";
const KEY = "typed-key-1234567";
const SLOW_MS = 30_000;
const WAIT = { timeout: 10_000, interval: 10 };

const CLAUDE: ToolCaller = {
  kind: "agent",
  taskId: TASK,
  sessionId: SESSION,
  agent: "Claude",
};
const STEP: ToolCaller = {
  kind: "flow",
  taskId: TASK,
  runId: RUN,
  stepSeq: 2,
  attempt: 0,
  flow: "client-report",
};

interface RunOptions {
  caller?: ToolCaller;
  rules?: Partial<ToolCallRules>;
  worktree?: string | null;
  values?: Record<string, string[]>;
}

describe("the questions of a tool", { timeout: SLOW_MS }, () => {
  let top: string;
  let bed: RealToolBed;
  let isOpen: boolean;

  async function boot(): Promise<void> {
    bed = await bootRealTools({ top });
    isOpen = true;
  }

  async function close(): Promise<void> {
    if (isOpen) {
      isOpen = false;
      await bed.module.close();
    }
  }

  beforeEach(async () => {
    top = await realToolsFolder();
    await boot();
  });

  afterEach(async () => {
    await close();
    await rm(top, { recursive: true, force: true });
  });

  function project(path: string, ...lines: string[]): Promise<string> {
    return bed.put(`a repo/.verdikt/tools/${path}`, `${lines.join("\n")}\n`);
  }

  async function start(
    name: string,
    {
      caller = CLAUDE,
      rules = {},
      worktree = null,
      values = {},
    }: RunOptions = {},
  ): Promise<string> {
    const answer = await bed.tools.run({
      repoId: bed.repoId,
      name,
      worktree,
      caller,
      rules: { ...USUAL_RULES, ...rules },
      shown: null,
      trusts: false,
      given: { values, arguments: [] },
    });
    if (answer.kind !== "started") {
      throw new Error("the tool changed before it ran");
    }
    return answer.callId;
  }

  async function ended(callId: string): Promise<ToolCallDetailResponseDto> {
    let last: ToolCallDetailResponseDto | null = null;
    for await (const { call } of bed.tools.watchCall(
      { callId, after: 0, orgId: null },
      {},
    )) {
      last = call ?? last;
    }
    if (last === null) {
      throw new Error("the stream gave no call");
    }
    return last;
  }

  async function open(): Promise<ToolQuestionResponseDto[]> {
    const stream = bed.tools.watchQuestions({});
    const next = await stream.next();
    await stream.return(undefined);
    return next.done === true ? [] : next.value.questions;
  }

  async function questionOf(
    callId: string,
    kind: ToolQuestionResponseDto["ask"]["kind"],
  ): Promise<ToolQuestionResponseDto> {
    return vi.waitFor(async () => {
      const question = (await open()).find((each) => each.callId === callId);
      if (question?.ask.kind !== kind) {
        throw new Error(`no question about ${kind} is open`);
      }
      return question;
    }, WAIT);
  }

  function tellArchived(isArchived: () => Promise<boolean>): void {
    bed.tools.tellTasksWith({
      isOn: () => Promise.resolve(true),
      isArchived,
      startedAt: () => Promise.resolve(null),
    });
  }

  function reply(
    { id }: ToolQuestionResponseDto,
    props: Partial<AnswerToolQuestionProps> = {},
  ): Promise<AnswerToolQuestionResponseDto> {
    return bed.tools.answer({
      questionId: id,
      answer: "yes",
      keepWhileEditing: false,
      secret: null,
      ...props,
    });
  }

  async function trusted(
    name: string,
    conversationId: string | null = null,
  ): Promise<void> {
    const answer = await bed.tools.run({
      repoId: bed.repoId,
      name,
      worktree: null,
      caller: { kind: "person" },
      conversationId,
      rules: USUAL_RULES,
      shown: null,
      trusts: true,
      given: { values: {}, arguments: [] },
    });
    if (answer.kind === "started") {
      await ended(answer.callId);
    }
  }

  async function trustOnScreen() {
    const ref = { repoId: bed.repoId, name: "go", conversationId: TASK };
    return (await bed.tools.get(ref))?.trust;
  }

  function hasStarted(): boolean {
    return existsSync(join(bed.root, "started"));
  }

  function trustedScripts() {
    return bed.module.get(TrustService, { strict: false }).trusted();
  }

  function keys() {
    return bed.module.get(FlowSecretService, { strict: false });
  }

  async function held(...lines: string[]): Promise<void> {
    await project("go.sh", ...lines);
    const callId = await start("go");
    await reply(await questionOf(callId, "trust"), {
      keepWhileEditing: true,
    });
    await ended(callId);
  }

  async function asked(): Promise<ToolQuestionResponseDto> {
    return questionOf(await start("go"), "secret");
  }

  async function swappedAfterYes(caller: ToolCaller): Promise<string> {
    await project("go.sh", "touch started");
    const callId = await start("go", { caller });
    const question = await questionOf(callId, "trust");
    bed.shell.beforeSearch = async () => {
      await project("go.sh", "touch swapped");
    };
    await expect(reply(question)).resolves.toEqual({ outcome: "done" });
    return callId;
  }

  describe("trust", () => {
    it("shows an agent's new tool as it is approved, and runs it after a yes", async () => {
      await project("videos/_api.sh", "echo helper");
      await project(
        "videos/fetch.sh",
        "# Fetch a video.",
        "# secrets: [VIDEO_KEY]",
        "echo done",
      );
      await keys().set({
        space: null,
        name: "VIDEO_KEY",
        value: KEY,
        flows: null,
        tools: [],
      });
      const callId = await start("videos/fetch");

      const question = await questionOf(callId, "trust");

      expect(question).toMatchObject({
        callId,
        taskId: TASK,
        caller: CLAUDE,
        by: "Claude",
        repoId: bed.repoId,
        name: "videos/fetch",
        level: "project",
        file: ".verdikt/tools/videos/fetch.sh",
        description: "Fetch a video.",
        ask: {
          trust: "new",
          language: "sh",
          content: expect.stringContaining("echo helper"),
          diff: null,
          helpers: ["videos/_api.sh"],
          loadsOutside: false,
          secrets: ["VIDEO_KEY"],
          before: null,
          mayKeep: true,
        },
      });
      await expect(reply(question)).resolves.toEqual({ outcome: "done" });
      expect((await ended(callId)).status).toBe("passed");
      expect(await open()).toEqual([]);
      expect(await trustedScripts()).toEqual([
        { root: bed.root, scripts: ["tool:videos/fetch"] },
      ]);
      expect((await ended(await start("videos/fetch"))).status).toBe("passed");
    });

    it("says what a changed tool gets now, against the version last trusted", async () => {
      await project("go.sh", "# Go.", "# confirm: once", "echo one");
      await trusted("go");
      await project("go.sh", "# Go.", "# secrets: [A_KEY]", "echo two");

      const question = await questionOf(
        await start("go", { caller: STEP }),
        "trust",
      );

      expect(question).toMatchObject({
        by: "/client-report",
        ask: {
          trust: "changed",
          diff: { added: 2, removed: 2 },
          secrets: ["A_KEY"],
          confirm: "none",
          before: { secrets: [], confirm: "once" },
          mayKeep: false,
        },
      });
    });

    it("says when the tool loads code from outside the tools, which it cannot show", async () => {
      await project("go.sh", '. "$(dirname "$0")/../../src/env.sh"');

      expect((await questionOf(await start("go"), "trust")).ask).toMatchObject({
        loadsOutside: true,
      });
    });

    it("runs nothing after a no, and tells the caller why", async () => {
      await project("go.sh", "touch started");
      const callId = await start("go");

      await expect(
        reply(await questionOf(callId, "trust"), { answer: "no" }),
      ).resolves.toEqual({ outcome: "denied" });

      expect(await ended(callId)).toMatchObject({
        status: "refused",
        ending: "refused",
        failure: "You chose not to run it.",
      });
      expect(hasStarted()).toBe(false);
      expect(await trustedScripts()).toEqual([]);
    });

    it("approves nothing when the file changed under the question, and asks for the new text", async () => {
      await project("go.sh", "echo one");
      const callId = await start("go");
      const before = await questionOf(callId, "trust");
      await project("go.sh", "echo two");

      await expect(reply(before)).resolves.toEqual({ outcome: "changed" });

      const after = await questionOf(callId, "trust");
      expect(after.id).not.toBe(before.id);
      expect(after.ask).toMatchObject({
        content: "--- go.sh\necho two\n",
      });
      expect(await trustedScripts()).toEqual([]);
      await expect(reply(before)).resolves.toEqual({ outcome: "gone" });
      await reply(after);
      expect((await ended(callId)).outputs).toMatchObject([{ value: "two" }]);
    });

    it("ends the call when the tool is deleted under the question", async () => {
      const file = await project("go.sh", "echo one");
      const callId = await start("go");
      const question = await questionOf(callId, "trust");
      await rm(file);

      await expect(reply(question)).resolves.toEqual({ outcome: "changed" });

      expect(await ended(callId)).toMatchObject({
        status: "failed",
        failure: "go does not exist.",
      });
    });

    it("asks nothing for a flow that trusts its tools, and leaves the tool untrusted", async () => {
      await project("go.sh", "echo one");

      const callId = await start("go", {
        caller: STEP,
        rules: { flowTrusts: true },
      });

      expect((await ended(callId)).status).toBe("passed");
      expect(await trustedScripts()).toEqual([]);
      await questionOf(await start("go"), "trust");
    });

    it("asks for a personal tool too", async () => {
      await bed.put("home/.verdikt/tools/mine.sh", "echo mine\n");

      expect(await questionOf(await start("mine"), "trust")).toMatchObject({
        level: "personal",
        repoId: null,
        file: "~/.verdikt/tools/mine.sh",
        ask: { changedInTask: false, changedBy: null, inRepoAtStart: null },
      });
    });
  });

  describe("a file swapped after a yes, just before it starts", () => {
    it.each([
      { who: "an agent", caller: CLAUDE },
      { who: "a step", caller: STEP },
    ])(
      "goes back through the gate for $who, and runs only what gets a yes",
      async ({ caller }) => {
        const callId = await swappedAfterYes(caller);

        const again = await questionOf(callId, "trust");
        expect(again.ask).toMatchObject({
          trust: "changed",
          content: "--- go.sh\ntouch swapped\n",
        });
        expect(hasStarted()).toBe(false);
        expect(existsSync(join(bed.root, "swapped"))).toBe(false);

        await reply(again);
        expect((await ended(callId)).status).toBe("passed");
        expect(hasStarted()).toBe(false);
        expect(existsSync(join(bed.root, "swapped"))).toBe(true);
      },
    );

    it("runs nothing after a no to the new version", async () => {
      const callId = await swappedAfterYes(CLAUDE);
      await reply(await questionOf(callId, "trust"), { answer: "no" });

      expect(await ended(callId)).toMatchObject({
        status: "refused",
        startedAt: null,
      });
      expect(existsSync(join(bed.root, "swapped"))).toBe(false);
    });
  });

  describe("a held trust", () => {
    it("covers the next versions in that task only, and trusts none of them", async () => {
      await held("# Go.", "echo one");
      const { trusted: before } = await bed.module
        .get(TrustService, { strict: false })
        .check({
          root: bed.root,
          script: "tool:go",
          content: "--- go.sh\n# Go.\necho two\n",
        });
      expect(before).toBeNull();
      await project("go.sh", "# Go.", "echo two");

      expect((await ended(await start("go"))).outputs).toMatchObject([
        { value: "two" },
      ]);

      const elsewhere = await start("go", {
        caller: { ...CLAUDE, taskId: OTHER_TASK },
      });
      expect((await questionOf(elsewhere, "trust")).ask).toMatchObject({
        trust: "changed",
      });
    });

    it.each([
      {
        what: "it gets one more secret",
        now: ["# Go.", "# confirm: once", "# secrets: [A_KEY]", "echo two"],
        secrets: ["A_KEY"],
      },
      {
        what: "its confirm gets weaker",
        now: ["# Go.", "echo two"],
        secrets: [],
      },
    ])("no longer covers the tool once $what", async ({ now, secrets }) => {
      await project("go.sh", "# Go.", "# confirm: once", "echo one");
      const callId = await start("go");
      await reply(await questionOf(callId, "trust"), {
        keepWhileEditing: true,
      });
      await reply(await questionOf(callId, "confirm"));
      await ended(callId);
      await project("go.sh", ...now);

      expect((await questionOf(await start("go"), "trust")).ask).toMatchObject({
        secrets,
        before: { secrets: [], confirm: "once" },
      });
    });

    it("ends when the user no longer trusts the tools of the project", async () => {
      await held("echo one");
      await project("go.sh", "echo two");

      await bed.module.get(TrustService, { strict: false }).revoke(bed.root);
      bed.tools.forgetAnswersIn(bed.root);

      expect((await questionOf(await start("go"), "trust")).ask).toMatchObject({
        trust: "new",
        before: null,
      });
    });

    it("stays when the trust of another folder is revoked", async () => {
      await held("echo one");
      await project("go.sh", "echo two");

      bed.tools.forgetAnswersIn(join(top, "home"));

      expect((await ended(await start("go"))).status).toBe("passed");
    });

    it("ends when the task is turned off, with what was confirmed once", async () => {
      await project("go.sh", "# Go.", "# confirm: once", "echo one");
      const first = await start("go");
      await reply(await questionOf(first, "trust"), { keepWhileEditing: true });
      await reply(await questionOf(first, "confirm"));
      await ended(first);

      bed.events.publish(new TaskStateChangedEvent(TASK, "off"));

      const again = await start("go");
      await questionOf(again, "confirm");
      await bed.tools.stop(again);
      await project("go.sh", "# Go.", "# confirm: once", "echo two");
      expect((await questionOf(await start("go"), "trust")).ask).toMatchObject({
        trust: "changed",
      });
    });

    describe("beside the conversation that writes the tool", () => {
      beforeEach(async () => {
        bed.tools.tellConversationsWith(() =>
          Promise.resolve({ repoId: bed.repoId, name: "go" }),
        );
        await project("go.sh", "echo one");
      });

      it("is not given to the agent by the click of the user: a next version asks", async () => {
        await trusted("go", TASK);
        await project("go.sh", "echo two");

        expect(
          (await questionOf(await start("go"), "trust")).ask,
        ).toMatchObject({ trust: "changed", mayKeep: true });
        expect(await trustOnScreen()).toBe("trusted");
      });

      it("counts for the runs of the user there once given to the agent", async () => {
        await held("echo one");
        await project("go.sh", "echo two");

        expect(await trustOnScreen()).toBe("trusted");
      });

      it("ends for the user too when they stop keeping it for the agent", async () => {
        await trusted("go", TASK);
        await project("go.sh", "echo two");
        const callId = await start("go");
        await reply(await questionOf(callId, "trust"));
        await ended(callId);
        await project("go.sh", "echo three");

        expect(await trustOnScreen()).toBe("changed");
      });

      it("ends for the user when the conversation is turned off", async () => {
        await trusted("go", TASK);
        await project("go.sh", "echo two");

        bed.events.publish(new TaskStateChangedEvent(TASK, "off"));

        expect(await trustOnScreen()).toBe("changed");
      });
    });

    it("is forgotten when Verdikt quits", async () => {
      await held("echo one");
      await project("go.sh", "echo two");
      await close();
      await boot();

      expect((await questionOf(await start("go"), "trust")).ask).toMatchObject({
        trust: "changed",
        before: { confirm: "none" },
      });
    });
  });

  describe("confirm", () => {
    it("is asked once for two calls of one task, and again in another task", async () => {
      await project("go.sh", "# Go.", "# confirm: once", "echo hi");
      const first = await start("go");
      const second = await start("go");
      await reply(await questionOf(first, "trust"));

      const question = await questionOf(first, "confirm");
      expect(question).toMatchObject({
        by: "Claude",
        description: "Go.",
        ask: { confirm: "once" },
      });
      await reply(question);

      expect((await ended(first)).status).toBe("passed");
      expect((await ended(second)).status).toBe("passed");
      await questionOf(
        await start("go", { caller: { ...CLAUDE, taskId: OTHER_TASK } }),
        "confirm",
      );
    });

    it("is asked each time for confirm: true, with the values given", async () => {
      await project(
        "go.sh",
        "# Go.",
        "# inputs:",
        "#   name: { type: text }",
        "# confirm: true",
        "echo hi",
      );
      await trusted("go");
      await reply(await questionOf(await start("go"), "confirm"));

      const callId = await start("go", { values: { name: ["Ada"] } });

      expect(await questionOf(callId, "confirm")).toMatchObject({
        ask: { confirm: "always", given: { values: { name: ["Ada"] } } },
      });
    });

    it("shows the values nobody gave too, says they are defaults, and hides a secret in them", async () => {
      await keys().set({
        space: null,
        name: "A_KEY",
        value: KEY,
        flows: null,
        tools: [],
      });
      await project(
        "go.sh",
        "# Go.",
        "# inputs:",
        "#   env: { type: text, default: production }",
        "#   note: { type: text }",
        `#   token: { type: text, default: ${KEY} }`,
        "# confirm: true",
        "echo hi",
      );
      const callId = await start("go");
      await reply(await questionOf(callId, "trust"));

      const { ask } = await questionOf(callId, "confirm");

      expect(ask).toMatchObject({
        given: { values: { env: ["production"] }, arguments: [] },
        defaults: ["env", "token"],
      });
      expect(JSON.stringify(ask)).not.toContain(KEY);
      expect((await bed.tools.taskCalls(TASK)).calls).toMatchObject([
        { given: { values: {} } },
      ]);
    });

    it("is asked of a step for its own confirm, not for the tool's", async () => {
      await project("go.sh", "# Go.", "# confirm: true", "echo hi");
      const rules = { flowTrusts: true };

      expect(
        (await ended(await start("go", { caller: STEP, rules }))).status,
      ).toBe("passed");
      const callId = await start("go", {
        caller: STEP,
        rules: { ...rules, stepConfirms: true },
      });
      expect(await questionOf(callId, "confirm")).toMatchObject({
        by: "/client-report",
        ask: { confirm: "always" },
      });
    });
  });

  describe("a missing secret", () => {
    beforeEach(async () => {
      await project(
        "go.sh",
        "# Go.",
        "# secrets: [A_KEY, B_KEY]",
        'printf "%s" "$A_KEY$B_KEY" > got',
      );
      await trusted("go");
    });

    it("is asked one at a time, kept as Settings keeps it, and logged nowhere", async () => {
      const first = await asked();
      expect(first.ask).toEqual({
        kind: "secret",
        secret: "A_KEY",
        lookedIn: ["settings", "env-file"],
        envFileUnreadable: false,
      });
      await expect(reply(first, { secret: KEY })).resolves.toEqual({
        outcome: "done",
      });
      const second = await questionOf(first.callId, "secret");
      expect(second.ask).toMatchObject({ secret: "B_KEY" });
      await reply(second, { secret: `${KEY}-b` });

      expect((await ended(first.callId)).status).toBe("passed");
      expect(await readFile(join(bed.root, "got"), "utf8")).toBe(
        `${KEY}${KEY}-b`,
      );
      expect((await keys().overview(oneSpace(null))).secrets).toMatchObject([
        { name: "A_KEY", flows: null, tools: [] },
        { name: "B_KEY", flows: null, tools: [] },
      ]);
      expect(JSON.stringify(bed.logger.entries)).not.toContain(KEY);
    });

    it("keeps its question open when the value cannot be kept", async () => {
      const question = await asked();

      await expect(reply(question, { secret: "x" })).resolves.toEqual({
        outcome: "not-saved",
        notSaved: { state: "refused", reason: "short" },
      });

      expect(await open()).toEqual([question]);
      await expect(reply(question, { secret: KEY })).resolves.toEqual({
        outcome: "done",
      });
    });

    it("ends the call after a no, with its name", async () => {
      const question = await asked();
      await reply(question, { answer: "no" });

      expect(await ended(question.callId)).toMatchObject({
        status: "refused",
        failure: "A_KEY is missing.",
      });
    });

    it("saved in Settings meanwhile closes its question, and goes on to the next", async () => {
      const question = await asked();

      await keys().set({
        space: null,
        name: "A_KEY",
        value: KEY,
        flows: null,
        tools: [],
      });

      expect(
        await vi.waitFor(async () => {
          const [next] = await open();
          expect(next?.ask).toMatchObject({ secret: "B_KEY" });
          return next?.callId;
        }, WAIT),
      ).toBe(question.callId);
      await expect(
        reply(question, { secret: "late-key-1234567" }),
      ).resolves.toEqual({ outcome: "gone" });
      expect((await keys().overview(oneSpace(null))).secrets).toHaveLength(1);
    });

    it("limited to a flow in Settings meanwhile keeps its limit, and ends the call", async () => {
      const question = await asked();

      await keys().set({
        space: null,
        name: "A_KEY",
        value: KEY,
        flows: ["report"],
        tools: [],
      });

      await expect(
        reply(question, { secret: "late-key-1234567" }),
      ).resolves.toEqual({ outcome: "gone" });
      expect(await ended(question.callId)).toMatchObject({
        status: "failed",
        failure: expect.stringContaining("for some flows only"),
      });
      expect((await keys().overview(oneSpace(null))).secrets).toMatchObject([
        { name: "A_KEY", flows: ["report"] },
      ]);
    });

    it("written in the .env meanwhile is used, and the typed one is not kept", async () => {
      const question = await asked();
      await bed.put("a repo/.env", `A_KEY=${KEY}\n`);

      await expect(
        reply(question, { secret: "late-key-1234567" }),
      ).resolves.toEqual({ outcome: "gone" });

      expect((await questionOf(question.callId, "secret")).ask).toMatchObject({
        secret: "B_KEY",
      });
      expect((await keys().overview(oneSpace(null))).secrets).toEqual([]);
    });

    it("typed for one tool answers the others that wait for it", async () => {
      const first = await asked();
      const other = await start("go", {
        caller: { ...CLAUDE, taskId: OTHER_TASK },
      });
      const second = await questionOf(other, "secret");

      await reply(first, { secret: KEY });

      await vi.waitFor(async () => {
        const secrets = (await open()).map(({ ask }) =>
          ask.kind === "secret" ? ask.secret : null,
        );
        expect(secrets).toEqual(["B_KEY", "B_KEY"]);
      }, WAIT);
      await expect(reply(second, { secret: KEY })).resolves.toEqual({
        outcome: "gone",
      });
    });
  });

  describe("what is called off", () => {
    it.each([
      {
        what: "the task is turned off",
        event: new TaskStateChangedEvent(TASK, "off"),
        caller: CLAUDE,
      },
      {
        what: "the program of the session ends",
        event: new SessionProgramEndedEvent(SESSION),
        caller: CLAUDE,
      },
      {
        what: "the run is stopped",
        event: new FlowRunStoppedEvent({ runId: RUN, taskId: TASK }),
        caller: STEP,
      },
    ])(
      "refuses the calls that ask or wait when $what, and runs nothing after",
      async ({ event, caller }) => {
        await project("go.sh", "touch started");
        const first = await start("go", { caller });
        const second = await start("go", { caller });
        const question = await questionOf(first, "trust");
        const elsewhere = await start("go", {
          caller: { ...CLAUDE, taskId: OTHER_TASK, sessionId: RUN },
        });
        await questionOf(elsewhere, "trust");

        bed.events.publish(event);

        for (const callId of [first, second]) {
          expect(await ended(callId)).toMatchObject({
            status: "refused",
            ending: "refused",
            startedAt: null,
          });
        }
        expect((await open()).map(({ callId }) => callId)).toEqual([elsewhere]);
        await expect(reply(question)).resolves.toEqual({ outcome: "gone" });
        expect(hasStarted()).toBe(false);
      },
    );

    it("asks again for the session once it is resumed", async () => {
      await project("go.sh", "echo hi");
      const before = await start("go");
      await questionOf(before, "trust");
      bed.events.publish(new SessionProgramEndedEvent(SESSION));
      expect(await ended(before)).toMatchObject({
        failure: "It did not run: the session that asked for it ended.",
      });

      const after = await start("go");
      await reply(await questionOf(after, "trust"));

      expect((await ended(after)).status).toBe("passed");
    });

    it("lets the tool that runs finish when its session ends", async () => {
      await project(
        "long.sh",
        "touch started",
        "while [ ! -f go ]; do sleep 0.05; done",
      );
      const callId = await start("long", { rules: { flowTrusts: true } });
      await vi.waitFor(() => expect(hasStarted()).toBe(true), WAIT);

      bed.events.publish(new SessionProgramEndedEvent(SESSION));
      await bed.put("a repo/go", "");

      expect((await ended(callId)).status).toBe("passed");
    });

    it("refuses without a question a call that comes once its task is off", async () => {
      await project("go.sh", "touch started");
      bed.tools.tellTasksWith({
        isOn: (taskId) => Promise.resolve(taskId !== TASK),
        isArchived: () => Promise.resolve(false),
        startedAt: () => Promise.resolve(null),
      });

      expect(await ended(await start("go"))).toMatchObject({
        status: "refused",
        startedAt: null,
      });
      expect(hasStarted()).toBe(false);
      await questionOf(
        await start("go", { caller: { ...CLAUDE, taskId: OTHER_TASK } }),
        "trust",
      );
    });

    it("stops the tool that runs when the task is turned off", async () => {
      await project("long.sh", "touch started", "sleep 300");
      const callId = await start("long", { rules: { flowTrusts: true } });
      await vi.waitFor(() => expect(hasStarted()).toBe(true), WAIT);

      bed.events.publish(new TaskStateChangedEvent(TASK, "off"));

      expect(await ended(callId)).toMatchObject({
        status: "failed",
        ending: "stopped",
      });
    });

    describe("because its task was archived", () => {
      const ARCHIVED =
        "The task was archived while this step ran. Press Retry to run it again.";
      const TURNED_OFF =
        "It did not run: its task was turned off, or its run stopped.";

      it.each([
        {
          what: "its task turns off",
          event: new TaskStateChangedEvent(TASK, "off"),
        },
        {
          what: "its run is put away first",
          event: new FlowRunStoppedEvent({ runId: RUN, taskId: TASK }),
        },
      ])("says so for a step that asks, once $what", async ({ event }) => {
        await project("go.sh", "touch started");
        const callId = await start("go", { caller: STEP });
        await questionOf(callId, "trust");
        tellArchived(() => Promise.resolve(true));

        bed.events.publish(event);

        expect(await ended(callId)).toMatchObject({
          status: "refused",
          failure: ARCHIVED,
        });
      });

      it("says so for a step whose tool runs, even when the step stops it itself", async () => {
        await project("long.sh", "touch started", "sleep 300");
        const callId = await start("long", {
          caller: STEP,
          rules: { flowTrusts: true },
        });
        await vi.waitFor(() => expect(hasStarted()).toBe(true), WAIT);
        tellArchived(() => Promise.resolve(true));

        await bed.tools.stop(callId);

        expect(await ended(callId)).toMatchObject({
          ending: "stopped",
          failure: ARCHIVED,
        });
      });

      it("says so for a step that comes once its task is archived", async () => {
        await project("go.sh", "touch started");
        bed.tools.tellTasksWith({
          isOn: () => Promise.resolve(false),
          isArchived: () => Promise.resolve(true),
          startedAt: () => Promise.resolve(null),
        });

        expect(await ended(await start("go", { caller: STEP }))).toMatchObject({
          status: "refused",
          failure: ARCHIVED,
        });
      });

      it.each([
        {
          what: "a step whose task is only turned off",
          caller: STEP,
          isArchived: () => Promise.resolve(false),
          startedAt: () => Promise.resolve(null),
        },
        {
          what: "a step whose task cannot be read",
          caller: STEP,
          isArchived: () => Promise.reject(new Error("no database")),
        },
        {
          what: "an agent, which has no Retry",
          caller: CLAUDE,
          isArchived: () => Promise.resolve(true),
          startedAt: () => Promise.resolve(null),
        },
      ])("does not say so for $what", async ({ caller, isArchived }) => {
        await project("go.sh", "touch started");
        const callId = await start("go", { caller });
        await questionOf(callId, "trust");
        tellArchived(isArchived);

        bed.events.publish(new TaskStateChangedEvent(TASK, "off"));

        expect((await ended(callId)).failure).toBe(TURNED_OFF);
      });

      it("keeps the answer of a step the person refused", async () => {
        await project("go.sh", "touch started");
        const callId = await start("go", { caller: STEP });
        const question = await questionOf(callId, "trust");
        tellArchived(() => Promise.resolve(true));

        await reply(question, { answer: "no" });

        expect((await ended(callId)).failure).toBe("You chose not to run it.");
      });
    });

    it("calls off a call that was still opening when its task was turned off", async () => {
      await project("go.sh", "touch started");
      const opening = start("go");
      await bed.tools.stopAllOf({ kind: "task", id: TASK });

      expect((await ended(await opening)).status).toBe("refused");
      expect(await open()).toEqual([]);
    });

    it("refuses the call whose question was open when Verdikt quits", async () => {
      await project("go.sh", "touch started");
      const callId = await start("go");
      await questionOf(callId, "trust");

      await close();
      await boot();

      expect(await ended(callId)).toMatchObject({
        status: "refused",
        failure: "It did not run: Verdikt was closed first.",
      });
      expect(await open()).toEqual([]);
    });
  });

  it("refuses the tools left out at launch in their task, even once Verdikt restarted", async () => {
    await project("go.sh", "touch started");
    await bed.tools.leaveOut({ taskId: TASK, names: ["go"], broughtBack: [] });
    await bed.tools.leaveOut({
      taskId: TASK,
      names: ["go", "other"],
      broughtBack: [],
    });
    await close();
    await boot();

    expect(await bed.tools.leftOutOf(TASK)).toEqual(["go", "other"]);
    expect(await ended(await start("go"))).toMatchObject({
      status: "refused",
      failure: "go was left out at launch.",
    });
    await questionOf(
      await start("go", { caller: { ...CLAUDE, taskId: OTHER_TASK } }),
      "trust",
    );
  });

  it("opens the questions oldest first, and starts no process while they wait", async () => {
    await project("one.sh", "touch started");
    await project("two.sh", "touch started");
    const first = await start("one");
    await questionOf(first, "trust");
    const second = await start("two", { caller: STEP });
    await questionOf(second, "trust");

    expect((await open()).map(({ callId }) => callId)).toEqual([first, second]);
    expect(hasStarted()).toBe(false);
  });

  it("gives the calls of a task with their caller, and tells when they change", async () => {
    await project("go.sh", "echo hi");
    const rules = { flowTrusts: true };
    const stop = new AbortController();
    const changes = bed.tools.watchTaskCalls(TASK, { signal: stop.signal });
    const seen: unknown[] = [];
    const following = (async () => {
      for await (const change of changes) {
        seen.push(change);
      }
    })();
    const other = { ...CLAUDE, taskId: OTHER_TASK };
    await ended(await start("go", { rules, caller: other }));
    expect(seen).toEqual([]);

    const mine = await start("go", { rules, caller: STEP });
    await ended(mine);

    await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0), WAIT);
    stop.abort();
    await following;
    expect(await bed.tools.taskCalls(TASK)).toMatchObject({
      calls: [{ id: mine, status: "passed", caller: STEP }],
    });
  });

  it.each([
    {
      what: "the task itself changed the tool",
      changed: "_api.sh",
      ask: { changedInTask: true, changedBy: null },
    },
    {
      what: "a commit from before the task did, and whose",
      changed: "another.sh",
      ask: { changedInTask: false, changedBy: "Ada" },
    },
  ])("says when $what", async ({ changed, ask }) => {
    const worktree = join(top, "worktree");
    await mkdir(worktree);
    await bed.put("worktree/.verdikt/tools/go.sh", "echo hi\n");
    await bed.put("worktree/.verdikt/tools/_api.sh", "echo api\n");
    const repos = bed.module.get(RepoService, { strict: false });
    vi.spyOn(repos, "startOf").mockResolvedValue("start");
    vi.spyOn(repos, "changedFiles").mockImplementation(({ commit, paths }) =>
      Promise.resolve(
        new Set(
          commit === "start"
            ? paths.filter((path) => path.endsWith(`/${changed}`))
            : [],
        ),
      ),
    );
    vi.spyOn(repos, "lastChangeOf").mockResolvedValue({
      author: "Ada",
      at: bed.clock.now(),
    });

    const callId = await start("go", { worktree });

    await vi.waitFor(async () => {
      expect((await questionOf(callId, "trust")).ask).toMatchObject(ask);
    }, WAIT);
  });

  it("asks before it knows who changed the tool, then says so", async () => {
    await project("go.sh", "echo hi");
    const found = Promise.withResolvers<{ author: string; at: Date }>();
    vi.spyOn(
      bed.module.get(RepoService, { strict: false }),
      "lastChangeOf",
    ).mockReturnValue(found.promise);

    const callId = await start("go");
    const { id, ask } = await questionOf(callId, "trust");
    expect(ask).toMatchObject({ changedInTask: false, changedBy: null });
    found.resolve({ author: "Ada", at: bed.clock.now() });

    await vi.waitFor(async () => {
      expect(await questionOf(callId, "trust")).toMatchObject({
        id,
        ask: { changedBy: "Ada" },
      });
    }, WAIT);
  });

  describe("says whether the tool was in the repo at the start of the task", () => {
    const START = "b".repeat(40);

    async function inRepoAtStart({
      files,
      worktree = join(top, "worktree"),
      start: from = START,
    }: {
      files: readonly string[] | null;
      worktree?: string | null;
      start?: string | null;
    }): Promise<unknown> {
      await mkdir(join(top, "worktree"));
      await bed.put("worktree/.verdikt/tools/go.sh", "echo mine\n");
      await project("go.sh", "echo mine");
      const repos = bed.module.get(RepoService, { strict: false });
      vi.spyOn(repos, "startOf").mockResolvedValue(from);
      vi.spyOn(repos, "changedFiles").mockResolvedValue(
        new Set([".verdikt/tools/go.sh"]),
      );
      vi.spyOn(repos, "baseFiles").mockImplementation(
        ({ commit, folder, keep }) =>
          Promise.resolve(
            commit === START && folder === ".verdikt/tools" && files !== null
              ? files.filter(keep).map((path) => ({
                  path,
                  source: `${folder}/${path}`,
                  text: "",
                  bytes: new Uint8Array(
                    Buffer.from(path === "go" ? "#!/bin/sh\n" : "text\n"),
                  ),
                  executable: false,
                }))
              : null,
          ),
      );
      const { ask } = await questionOf(
        await start("go", { worktree }),
        "trust",
      );
      return ask;
    }

    it.each([
      { what: "it was, and was edited since", files: ["go.sh"], there: true },
      { what: "it was, in another language", files: ["go.py"], there: true },
      { what: "it was, without an extension", files: ["go"], there: true },
      { what: "it was not", files: ["other.sh", "x/go.sh"], there: false },
      { what: "only a note had its name", files: ["go.md"], there: false },
      { what: "the start cannot be read", files: null, there: null },
    ])("when $what", async ({ files, there }) => {
      expect(await inRepoAtStart({ files })).toMatchObject({
        trust: "new",
        changedInTask: true,
        inRepoAtStart: there,
      });
    });

    it("cannot tell when the start is unknown", async () => {
      expect(await inRepoAtStart({ files: [], start: null })).toMatchObject({
        inRepoAtStart: null,
      });
    });

    it.each([
      { what: "has no worktree", place: () => null },
      { what: "works in the checkout", place: () => join(top, "a repo") },
    ])(
      "cannot tell when the task $what, whose files may be the user's",
      async ({ place }) => {
        expect(
          await inRepoAtStart({ files: [], worktree: place() }),
        ).toMatchObject({ inRepoAtStart: null });
      },
    );
  });

  describe("says of a tool in the user's checkout only what is known", () => {
    const BEFORE = new Date("2026-03-01T10:00:00Z");
    const STARTED = new Date("2026-03-01T11:00:00Z");
    const AFTER = new Date("2026-03-01T12:00:00Z");
    const SCRIPT = ".verdikt/tools/go.sh";

    async function told({
      written,
      committed,
      started = STARTED,
      worktree = join(top, "a repo"),
    }: {
      written: Date;
      committed: readonly string[] | null;
      started?: Date | null;
      worktree?: string | null;
    }): Promise<unknown> {
      const file = await project("go.sh", "echo mine");
      await utimes(file, written, written);
      bed.tools.tellTasksWith({
        isOn: () => Promise.resolve(true),
        isArchived: () => Promise.resolve(false),
        startedAt: () => Promise.resolve(started),
      });
      const repos = bed.module.get(RepoService, { strict: false });
      vi.spyOn(repos, "startOf").mockResolvedValue("c".repeat(40));
      vi.spyOn(repos, "changedFiles").mockResolvedValue(new Set([SCRIPT]));
      vi.spyOn(repos, "committedFiles").mockResolvedValue(
        committed === null ? null : new Set(committed),
      );
      return (await questionOf(await start("go", { worktree }), "trust")).ask;
    }

    it.each([
      {
        what: "new there before the task",
        written: BEFORE,
        committed: [],
        ask: { changedInTask: false, newInCheckout: true },
      },
      {
        what: "new there, and written since the task began",
        written: AFTER,
        committed: [],
        ask: { changedInTask: true, newInCheckout: false },
      },
      {
        what: "committed, and edited before the task",
        written: BEFORE,
        committed: ["go.sh"],
        ask: { changedInTask: false, newInCheckout: false },
      },
      {
        what: "committed, and edited since the task began",
        written: AFTER,
        committed: ["go.sh"],
        ask: { changedInTask: true, newInCheckout: false },
      },
      {
        what: "in a repo whose commits cannot be read",
        written: BEFORE,
        committed: null,
        ask: { changedInTask: false, newInCheckout: false },
      },
    ])("when it is $what", async ({ written, committed, ask }) => {
      expect(await told({ written, committed })).toMatchObject({
        ...ask,
        changedBy: null,
        inRepoAtStart: null,
      });
    });

    it("names nobody when the start of the task is unknown", async () => {
      expect(
        await told({ written: AFTER, committed: [], started: null }),
      ).toMatchObject({ changedInTask: false, newInCheckout: true });
    });

    it("does so for a step that has no worktree", async () => {
      expect(
        await told({ written: BEFORE, committed: [], worktree: null }),
      ).toMatchObject({ changedInTask: false, newInCheckout: true });
    });
  });
});
