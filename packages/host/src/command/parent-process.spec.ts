import type { ProcessSnapshot } from "@repo/core/modules/process/process.service";
import { originOf } from "@repo/host/command/parent-process";
import { describe, expect, it } from "vitest";

const HOST = 100;
const PTY = 200;

function row(pid: number, ppid: number): ProcessSnapshot["rows"][number] {
  return { pid, ppid, pgid: pid, startedAtSeconds: 1, isZombie: false };
}

const SNAPSHOT: ProcessSnapshot = {
  rows: [
    row(HOST, 1),
    row(PTY, 50),
    row(300, PTY),
    row(301, 300),
    row(302, 301),
    row(400, PTY),
    row(401, 400),
    row(500, HOST),
    row(501, 500),
    row(600, HOST),
    row(601, 600),
    row(700, 1),
    row(701, 700),
  ],
  owned: [
    {
      owner: { kind: "session", id: "s" },
      members: [{ pid: 300, startedAtSeconds: 1 }],
    },
    {
      owner: { kind: "worktree", id: "t" },
      members: [
        { pid: 400, startedAtSeconds: 1 },
        { pid: 500, startedAtSeconds: 1 },
      ],
    },
    {
      owner: { kind: "flow-step", id: "r" },
      members: [{ pid: 600, startedAtSeconds: 1 }],
    },
  ],
};

describe("originOf", () => {
  it.each([
    {
      who: "a shell the agent of a session opened",
      pid: 302,
      origin: "agent-or-script",
    },
    {
      who: "the shell of a task, opened by a person",
      pid: 401,
      origin: "person",
    },
    {
      who: "a launch script, which the host started itself",
      pid: 501,
      origin: "agent-or-script",
    },
    { who: "a script step", pid: 601, origin: "agent-or-script" },
    { who: "a terminal of the person", pid: 701, origin: "person" },
    { who: "a process the table does not know", pid: 999, origin: "unknown" },
    { who: "the first process of the system", pid: 1, origin: "unknown" },
    { who: "the host itself", pid: HOST, origin: "unknown" },
  ])("$who", ({ pid, origin }) => {
    expect(originOf({ pid, hostPid: HOST, snapshot: SNAPSHOT })).toBe(origin);
  });
});
