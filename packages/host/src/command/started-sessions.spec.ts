import type { SessionRights } from "@repo/core/modules/session/session.service";
import type { Actor } from "@repo/host/command/actor";
import { type PlannedCall, planned } from "@repo/host/command/command-plan";
import {
  SESSIONS_STARTED_AT_MOST,
  StartedSessions,
} from "@repo/host/command/started-sessions";
import { beforeEach, describe, expect, it } from "vitest";

const RIGHTS = {
  taskId: "task",
  agentLabel: "Claude",
  permissionMode: "auto",
  widestMode: "auto",
  sandboxed: false,
  awaitsPerson: false,
  awaited: [],
} satisfies Omit<SessionRights, "isOn">;

function agent(sessionId: string): Actor {
  return { kind: "session", taskId: "task", sessionId };
}

function starting(id: string): PlannedCall {
  return planned("session.create", {
    input: {
      id,
      taskId: "task",
      prompt: "go",
      model: "opus",
      effort: "high",
      permissionMode: "auto",
      fastMode: false,
    },
    about: { title: "go" },
  });
}

describe("StartedSessions", () => {
  const off = new Set<string>();
  let started: StartedSessions;

  beforeEach(() => {
    off.clear();
    started = new StartedSessions({
      rightsOf: (id) => Promise.resolve({ ...RIGHTS, isOn: !off.has(id) }),
    });
  });

  async function startAll(actor: Actor): Promise<void> {
    for (let n = 0; n < SESSIONS_STARTED_AT_MOST; n += 1) {
      await started.reserve(actor, [starting(`s${String(n)}`)]);
    }
  }

  it("refuses an agent one more than eight sessions still on, and takes it once one is off", async () => {
    await startAll(agent("a"));

    await expect(started.reserve(agent("a"), [starting("x")])).rejects.toThrow(
      "8 sessions started by an agent are already on",
    );

    off.add("s3");
    await expect(
      started.reserve(agent("a"), [starting("x")]),
    ).resolves.toBeTypeOf("function");
  });

  it("counts what the sessions it started start in turn", async () => {
    await startAll(agent("a"));

    await expect(started.reserve(agent("s0"), [starting("x")])).rejects.toThrow(
      "already on",
    );
    await expect(
      started.reserve(agent("b"), [starting("x")]),
    ).resolves.toBeTypeOf("function");
  });

  it("does not let several commands at once pass together", async () => {
    const all = await Promise.allSettled(
      Array.from({ length: 12 }, (_, n) =>
        started.reserve(agent("a"), [starting(`s${String(n)}`)]),
      ),
    );

    expect(all.filter(({ status }) => status === "fulfilled")).toHaveLength(8);
  });

  it("gives the place back when the start failed, and never limits a person", async () => {
    await startAll(agent("a"));
    off.add("s0");
    const giveBack = await started.reserve(agent("a"), [starting("x")]);
    giveBack();

    await expect(
      started.reserve(agent("a"), [starting("y")]),
    ).resolves.toBeTypeOf("function");
    await expect(
      started.reserve({ kind: "person", via: "terminal" }, [starting("z")]),
    ).resolves.toBeTypeOf("function");
  });
});
