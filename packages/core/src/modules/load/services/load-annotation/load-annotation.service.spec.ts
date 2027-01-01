import type { LoadTask } from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import { ScriptRunStartedEvent } from "@repo/core/modules/script/domain/script-run/script-run-started.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import {
  bootLoad,
  LOAD_APP_ROOT,
  type LoadBed,
} from "@repo/core/test-utils/load-testing";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK = "task-a";
const SHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const TOKEN = `ghp_${"a1B2".repeat(9)}`;

const LINKED = { branch: null, main: false, locked: null, prunable: false };

function placed(name: string, repoId: string): LoadTask {
  return {
    taskId: name,
    repoId,
    worktreePath: `/work/${name}`,
    branch: null,
    ports: null,
  };
}

describe("LoadAnnotationService", () => {
  let bed: LoadBed;

  async function annotations() {
    return bed.db
      .selectFrom("load_annotation")
      .select(["task_id", "kind", "value"])
      .orderBy("at")
      .orderBy("kind")
      .execute();
  }

  async function ofKinds(...kinds: string[]) {
    return (await annotations()).filter((row) => kinds.includes(row.kind));
  }

  function onTask(branch: string | null): void {
    bed.context.current = {
      tasks: [
        {
          taskId: TASK,
          repoId: "repo-1",
          worktreePath: "/work/a",
          branch,
          ports: null,
        },
      ],
      sessionTask: new Map([
        ["session-a", TASK],
        ["session-b", TASK],
      ]),
      lanes: [],
      appRootPid: LOAD_APP_ROOT,
    };
  }

  beforeEach(async () => {
    bed = await bootLoad({
      env: { VERDIKT_APP_VERSION: "1.4.2" },
      timings: { sampleMs: 3_600_000, flushMs: 3_600_000 },
    });
    bed.clock.set(new Date("2026-05-04T09:00:00.000Z"));
    await bed.module.init();
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("records the version and the machine Verdikt starts on", async () => {
    expect(await ofKinds("version", "machine")).toEqual([
      {
        task_id: null,
        kind: "machine",
        value: JSON.stringify({
          v: 1,
          value: {
            chip: "Fake M1",
            cores: 8,
            memoryBytes: 17_179_869_184,
            os: "darwin",
            osVersion: "24.1.0",
          },
        }),
      },
      { task_id: null, kind: "version", value: "1.4.2" },
    ]);
  });

  it("records a task turned on and off, a repeated state once", async () => {
    bed.events.publish(new TaskStateChangedEvent(TASK, "on"));
    await expect.poll(() => ofKinds("turn")).toHaveLength(1);
    bed.clock.advance(1000);
    bed.events.publish(new TaskStateChangedEvent(TASK, "on"));
    bed.events.publish(new TaskStateChangedEvent(TASK, "off"));

    await expect
      .poll(() => ofKinds("turn"))
      .toEqual([
        { task_id: TASK, kind: "turn", value: "on" },
        { task_id: TASK, kind: "turn", value: "off" },
      ]);
  });

  it("records the script a task runs with the fingerprint of its bytes", async () => {
    bed.events.publish(new ScriptRunStartedEvent(TASK, "launch", "f1"));
    await expect.poll(() => ofKinds("script")).toHaveLength(1);
    bed.clock.advance(1000);
    bed.events.publish(new ScriptRunStartedEvent(TASK, "launch", "f1"));
    bed.events.publish(new ScriptRunStartedEvent(TASK, "launch", "f2"));

    await expect
      .poll(() => ofKinds("script"))
      .toEqual([
        { task_id: TASK, kind: "script", value: "launch f1" },
        { task_id: TASK, kind: "script", value: "launch f2" },
      ]);
  });

  it("records the commit, the skills and the flows of a task at each flush, only when they change", async () => {
    onTask("ada/login");
    bed.sources.heads.set("/work/a", SHA);
    bed.sources.flows.set("session-a", {
      runId: "run-1",
      status: "running",
      flowName: "rpi",
      source: null,
      steps: [
        {
          kind: "skill",
          id: "research",
          skill: "research",
          version: null,
          args: null,
          prompt: "/research",
          transition: "waits",
          status: null,
          round: 0,
        },
        {
          kind: "skill",
          id: "outline",
          skill: "outline",
          version: null,
          args: null,
          prompt: "/outline",
          transition: "waits",
          status: null,
          round: 0,
        },
      ],
      seq: 1,
      stepIndex: 1,
      round: 0,
      missing: [],
      stop: null,
      paused: false,
      conflict: null,
      suspension: null,
      answer: null,
      done: false,
      upcoming: null,
      next: null,
      parent: null,
      continues: false,
      skipTo: [],
      reruns: [],
    });
    bed.sources.flows.set("session-b", {
      runId: "run-1",
      status: "running",
      flowName: "review",
      source: null,
      steps: [
        {
          kind: "skill",
          id: "code-review",
          skill: "code-review",
          version: null,
          args: null,
          prompt: "/code-review",
          transition: "waits",
          status: null,
          round: 0,
        },
      ],
      seq: 0,
      stepIndex: 0,
      round: 0,
      missing: [],
      stop: null,
      paused: false,
      conflict: null,
      suspension: null,
      answer: null,
      done: false,
      upcoming: null,
      next: null,
      parent: null,
      continues: false,
      skipTo: [],
      reruns: [],
    });

    await bed.history.flush();
    await bed.history.flush();

    expect(await ofKinds("commit", "skill", "flow")).toEqual([
      { task_id: TASK, kind: "commit", value: `${SHA} ada/login` },
      { task_id: TASK, kind: "flow", value: "shared:review, shared:rpi" },
      {
        task_id: TASK,
        kind: "skill",
        value: "shared:code-review, shared:outline",
      },
    ]);
  });

  it("asks git once for the commits of every worktree of a repo, and alone for a repo of one or a worktree its list leaves out", async () => {
    bed.context.current = {
      tasks: [
        placed("a", "repo-1"),
        placed("b", "repo-1"),
        placed("c", "repo-1"),
        placed("gone", "repo-1"),
        placed("other", "repo-2"),
      ],
      lanes: [],
      sessionTask: new Map(),
      appRootPid: LOAD_APP_ROOT,
    };
    bed.sources.listed.set("/work/a", [
      { ...LINKED, path: "/work/a", head: "aaa" },
      { ...LINKED, path: "/work/b", head: "bbb" },
      { ...LINKED, path: "/work/gone", head: "ddd", prunable: true },
    ]);
    bed.sources.heads.set("/work/c", "ccc");
    bed.sources.heads.set("/work/other", "eee");

    await bed.history.flush();

    expect(bed.sources.asked.toSorted()).toEqual([
      "head /work/c",
      "head /work/gone",
      "head /work/other",
      "worktrees /work/a",
    ]);
    const commits = await ofKinds("commit");
    expect(
      new Map(commits.map(({ task_id, value }) => [task_id, value])),
    ).toEqual(
      new Map([
        ["a", "aaa"],
        ["b", "bbb"],
        ["c", "ccc"],
        ["other", "eee"],
      ]),
    );
  });

  it("asks once what the sessions of every task that is on play, and nothing of a task that is off", async () => {
    bed.context.current = {
      tasks: [placed("a", "repo-1"), placed("b", "repo-2")],
      lanes: [],
      sessionTask: new Map([
        ["session-a", "a"],
        ["session-off", "off"],
        ["session-b", "b"],
        ["session-b2", "b"],
      ]),
      appRootPid: LOAD_APP_ROOT,
    };

    await bed.history.flush();

    expect(bed.sources.playsAsked).toEqual([
      ["session-a", "session-b", "session-b2"],
    ]);
  });

  it("strips the list separator from a skill or flow name, so one name never reads as two", async () => {
    onTask(null);
    bed.sources.flows.set("session-a", {
      runId: "run-1",
      status: "running",
      flowName: "fix, then ship",
      source: null,
      steps: [
        {
          kind: "skill",
          id: "plan,review",
          skill: "plan,review",
          version: null,
          args: null,
          prompt: "/plan,review",
          transition: "waits",
          status: null,
          round: 0,
        },
      ],
      seq: 0,
      stepIndex: 0,
      round: 0,
      missing: [],
      stop: null,
      paused: false,
      conflict: null,
      suspension: null,
      answer: null,
      done: false,
      upcoming: null,
      next: null,
      parent: null,
      continues: false,
      skipTo: [],
      reruns: [],
    });

    await bed.history.flush();

    expect(await ofKinds("skill", "flow")).toEqual([
      { task_id: TASK, kind: "flow", value: "shared:fix then ship" },
      { task_id: TASK, kind: "skill", value: "shared:planreview" },
    ]);
  });

  it("marks a skill and a flow only the user has, so the upload can leave their names out", async () => {
    onTask(null);
    vi.spyOn(bed.sources, "playsOf").mockResolvedValue(
      new Map([
        [
          "session-a",
          {
            flowName: "mine",
            flowPersonal: true,
            skill: "diary",
            skillPersonal: true,
            done: false,
            next: null,
          },
        ],
      ]),
    );

    await bed.history.flush();

    expect(await ofKinds("skill", "flow")).toEqual([
      { task_id: TASK, kind: "flow", value: "personal:mine" },
      { task_id: TASK, kind: "skill", value: "personal:diary" },
    ]);
  });

  it("leaves out a flow run handed over to the session of its next step", async () => {
    onTask(null);
    bed.sources.flows.set("session-a", {
      runId: "run-1",
      status: "running",
      flowName: "rpi",
      source: null,
      steps: [
        {
          kind: "skill",
          id: "research",
          skill: "research",
          version: null,
          args: null,
          prompt: "/research",
          transition: "waits",
          status: null,
          round: 0,
        },
        {
          kind: "skill",
          id: "outline",
          skill: "outline",
          version: null,
          args: null,
          prompt: "/outline",
          transition: "waits",
          status: null,
          round: 0,
        },
      ],
      seq: 0,
      stepIndex: 0,
      round: 0,
      missing: [],
      stop: null,
      paused: false,
      conflict: null,
      suspension: null,
      answer: null,
      done: false,
      upcoming: null,
      next: { kind: "session", sessionId: "session-b" },
      parent: null,
      continues: false,
      skipTo: [],
      reruns: [],
    });
    bed.sources.flows.set("session-b", {
      runId: "run-1",
      status: "running",
      flowName: "rpi",
      source: null,
      steps: [
        {
          kind: "skill",
          id: "research",
          skill: "research",
          version: null,
          args: null,
          prompt: "/research",
          transition: "waits",
          status: null,
          round: 0,
        },
        {
          kind: "skill",
          id: "outline",
          skill: "outline",
          version: null,
          args: null,
          prompt: "/outline",
          transition: "waits",
          status: null,
          round: 0,
        },
      ],
      seq: 1,
      stepIndex: 1,
      round: 0,
      missing: [],
      stop: null,
      paused: false,
      conflict: null,
      suspension: null,
      answer: null,
      done: false,
      upcoming: null,
      next: null,
      parent: null,
      continues: false,
      skipTo: [],
      reruns: [],
    });

    await bed.history.flush();

    expect(await ofKinds("skill", "flow")).toEqual([
      { task_id: TASK, kind: "flow", value: "shared:rpi" },
      { task_id: TASK, kind: "skill", value: "shared:outline" },
    ]);
  });

  it("writes an empty skill and flow once for a task whose sessions run none, and no commit outside a repository", async () => {
    onTask(null);

    await bed.history.flush();
    await bed.history.flush();

    expect(await ofKinds("commit", "skill", "flow")).toEqual([
      { task_id: TASK, kind: "flow", value: "" },
      { task_id: TASK, kind: "skill", value: "" },
    ]);
  });

  it("records the end of a task's skills and flows once its sessions run none", async () => {
    onTask(null);
    bed.sources.flows.set("session-a", {
      runId: "run-1",
      status: "running",
      flowName: "rpi",
      source: null,
      steps: [
        {
          kind: "skill",
          id: "research",
          skill: "research",
          version: null,
          args: null,
          prompt: "/research",
          transition: "waits",
          status: null,
          round: 0,
        },
      ],
      seq: 0,
      stepIndex: 0,
      round: 0,
      missing: [],
      stop: null,
      paused: false,
      conflict: null,
      suspension: null,
      answer: null,
      done: false,
      upcoming: null,
      next: null,
      parent: null,
      continues: false,
      skipTo: [],
      reruns: [],
    });
    await bed.history.flush();
    bed.clock.advance(1000);
    bed.sources.flows.delete("session-a");

    await bed.history.flush();
    await bed.history.flush();

    expect(await ofKinds("skill", "flow")).toEqual([
      { task_id: TASK, kind: "flow", value: "shared:rpi" },
      { task_id: TASK, kind: "skill", value: "shared:research" },
      { task_id: TASK, kind: "flow", value: "" },
      { task_id: TASK, kind: "skill", value: "" },
    ]);
  });

  it("redacts a secret-looking branch name before it is written", async () => {
    onTask(`fix/${TOKEN}`);
    bed.sources.heads.set("/work/a", SHA);

    await bed.history.flush();

    const written = JSON.stringify(await annotations());
    expect(written).not.toContain(TOKEN);
    expect(await ofKinds("commit")).toEqual([
      {
        task_id: TASK,
        kind: "commit",
        value: expect.stringMatching(new RegExp(`^${SHA} fix/`, "u")),
      },
    ]);
  });

  it("records each change of Docker's reachability, the first state included", async () => {
    await bed.annotations.dockerChanged(true);
    await bed.annotations.dockerChanged(true);
    bed.clock.advance(1000);
    await bed.annotations.dockerChanged(false);

    expect(await ofKinds("docker")).toEqual([
      { task_id: null, kind: "docker", value: "reachable" },
      { task_id: null, kind: "docker", value: "unreachable" },
    ]);
  });

  it("logs an annotation it could not write, and writes it at the next change", async () => {
    await sql`create trigger refuse_annotation before insert on load_annotation begin select raise(abort, 'disk I/O error'); end`.execute(
      bed.db,
    );

    await bed.annotations.dockerChanged(true);
    await sql`drop trigger refuse_annotation`.execute(bed.db);
    bed.clock.advance(1000);
    await bed.annotations.dockerChanged(true);

    expect(bed.logger.messages("warn")).toEqual([
      "a load annotation could not be written",
    ]);
    expect(await ofKinds("docker")).toEqual([
      { task_id: null, kind: "docker", value: "reachable" },
    ]);
  });
});
