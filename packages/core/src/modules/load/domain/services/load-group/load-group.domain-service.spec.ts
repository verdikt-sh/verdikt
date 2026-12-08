import type {
  LoadContainer,
  LoadGroupKey,
} from "@repo/core/modules/load/domain/load.types";
import {
  type LoadContext,
  LoadGroupDomainService,
} from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import type { ProcessSnapshot } from "@repo/core/modules/process/process.service";
import { describe, expect, it } from "vitest";

type ProcessRow = ProcessSnapshot["rows"][number];
type OwnedProcesses = ProcessSnapshot["owned"][number];

const START = 1000;
const APP_ROOT = 100;

const CONTEXT: LoadContext = {
  tasks: [
    {
      taskId: "task-a",
      repoId: "repo-1",
      worktreePath: "/work/a",
      branch: "ada/login",
      ports: { base: 4300, size: 10 },
    },
    {
      taskId: "task-b",
      repoId: "repo-1",
      worktreePath: "/work/b",
      branch: null,
      ports: null,
    },
  ],
  sessionTask: new Map([["session-a", "task-a"]]),
  appRootPid: APP_ROOT,
};

const APP: LoadGroupKey = { subject: "app", subjectId: "", part: "all" };

function task(taskId: string, part: LoadGroupKey["part"]): LoadGroupKey {
  return { subject: "task", subjectId: taskId, part };
}

function row(pid: number, ppid = 1): ProcessRow {
  return { pid, ppid, pgid: pid, startedAtSeconds: START, isZombie: false };
}

function owned(owner: OwnedProcesses["owner"], pids: number[]): OwnedProcesses {
  return {
    owner,
    members: pids.map((pid) => ({ pid, startedAtSeconds: START })),
  };
}

function attribute(input: {
  rows: ProcessRow[];
  owned?: OwnedProcesses[];
  cwds?: Record<number, string>;
  cgroups?: Record<number, string>;
  containers?: LoadContainer[];
}): Map<number, LoadGroupKey> {
  const cwds = input.cwds ?? {};
  const cgroups = input.cgroups ?? {};
  return new LoadGroupDomainService().attribute({
    snapshot: { rows: input.rows, owned: input.owned ?? [] },
    context: CONTEXT,
    cwdOf: (process) => cwds[process.pid] ?? null,
    containerOf: (process) => cgroups[process.pid] ?? null,
    containers: input.containers ?? [],
  });
}

function container(
  id: string,
  shape: Partial<Omit<LoadContainer, "id">> = {},
): LoadContainer {
  return {
    id,
    composeWorkingDir: null,
    composeConfigFiles: [],
    bindSources: [],
    publicPorts: [],
    ...shape,
  };
}

function containerGroups(
  containers: LoadContainer[],
): Map<string, LoadGroupKey> {
  return new LoadGroupDomainService().containerGroups({
    containers,
    context: CONTEXT,
  });
}

describe("LoadGroupDomainService", () => {
  describe("a process Verdikt started for a task", () => {
    it("belongs to the task's sessions when its tree is owned by one of the task's sessions", () => {
      const groups = attribute({
        rows: [row(200), row(201, 200)],
        owned: [owned({ kind: "session", id: "session-a" }, [200, 201])],
      });

      expect(groups).toEqual(
        new Map([
          [200, task("task-a", "session")],
          [201, task("task-a", "session")],
        ]),
      );
    });

    it("belongs to the task's scripts when its tree is owned by the task's worktree or its file listing", () => {
      const groups = attribute({
        rows: [row(300), row(301)],
        owned: [
          owned({ kind: "worktree", id: "task-b" }, [300]),
          owned({ kind: "worktree-files", id: "task-a" }, [301]),
        ],
      });

      expect(groups).toEqual(
        new Map([
          [300, task("task-b", "script")],
          [301, task("task-a", "script")],
        ]),
      );
    });

    it("stays with its session when it works in another task's worktree", () => {
      const groups = attribute({
        rows: [row(200)],
        owned: [owned({ kind: "session", id: "session-a" }, [200])],
        cwds: { 200: "/work/b" },
      });

      expect(groups.get(200)).toEqual(task("task-a", "session"));
    });

    it("is not recorded when its session belongs to no task Verdikt knows", () => {
      const groups = attribute({
        rows: [row(APP_ROOT), row(200, APP_ROOT)],
        owned: [owned({ kind: "session", id: "session-gone" }, [200])],
      });

      expect(groups.has(200)).toBe(false);
    });
  });

  describe("a process of the user's own terminal or app", () => {
    it("is not recorded outside every worktree, even below the app", () => {
      const groups = attribute({
        rows: [row(APP_ROOT), row(400, APP_ROOT), row(401, 400)],
        owned: [owned({ kind: "terminal", id: "terminal-1" }, [400, 401])],
        cwds: { 400: "/home/me" },
      });

      expect([...groups.keys()]).toEqual([APP_ROOT]);
    });

    it("belongs to a task as other when it works inside the task's worktree", () => {
      const groups = attribute({
        rows: [row(400), row(500)],
        owned: [
          owned({ kind: "terminal", id: "terminal-1" }, [400]),
          owned({ kind: "open-in", id: "editor" }, [500]),
        ],
        cwds: { 400: "/work/a/src", 500: "/work/b" },
      });

      expect(groups).toEqual(
        new Map([
          [400, task("task-a", "other")],
          [500, task("task-b", "other")],
        ]),
      );
    });

    it("takes its tree with it when it works inside a worktree", () => {
      const groups = attribute({
        rows: [row(APP_ROOT), row(400, APP_ROOT), row(401, 400)],
        owned: [owned({ kind: "terminal", id: "terminal-1" }, [400, 401])],
        cwds: { 400: "/work/a" },
      });

      expect(groups.get(401)).toEqual(task("task-a", "other"));
    });
  });

  it("counts Verdikt's own git and CLI calls as Verdikt itself, wherever they work", () => {
    const groups = attribute({
      rows: [row(600), row(601)],
      owned: [
        owned({ kind: "git", id: "status" }, [600]),
        owned({ kind: "claude-code", id: "print" }, [601]),
      ],
      cwds: { 600: "/work/a" },
    });

    expect(groups).toEqual(
      new Map([
        [600, APP],
        [601, APP],
      ]),
    );
  });

  describe("a process Verdikt did not start", () => {
    it("belongs to the task whose worktree it works in, with its descendants, as other", () => {
      const groups = attribute({
        rows: [row(700), row(701, 700), row(702, 701)],
        cwds: { 700: "/work/b/apps/web", 701: "/tmp", 702: "/" },
      });

      expect(groups).toEqual(
        new Map([
          [700, task("task-b", "other")],
          [701, task("task-b", "other")],
          [702, task("task-b", "other")],
        ]),
      );
    });

    it("is not taken for a task whose worktree path only starts like its folder", () => {
      const groups = attribute({
        rows: [row(700)],
        cwds: { 700: "/work/a-copy" },
      });

      expect(groups.size).toBe(0);
    });

    it("counts the app's root and its descendants as Verdikt itself", () => {
      const groups = attribute({
        rows: [row(APP_ROOT), row(101, APP_ROOT), row(102, 101)],
      });

      expect(groups).toEqual(
        new Map([
          [APP_ROOT, APP],
          [101, APP],
          [102, APP],
        ]),
      );
    });

    it("is not recorded when it neither works in a worktree nor descends from the app", () => {
      const groups = attribute({
        rows: [row(APP_ROOT), row(800), row(801, 800)],
        cwds: { 800: "/home/me" },
      });

      expect(groups.has(800)).toBe(false);
      expect(groups.has(801)).toBe(false);
    });
  });

  it("puts a process in one group only, the first rule that matches", () => {
    const groups = attribute({
      rows: [row(APP_ROOT), row(200, APP_ROOT), row(201, 200)],
      owned: [
        owned({ kind: "git", id: "fetch" }, [201]),
        owned({ kind: "session", id: "session-a" }, [200, 201]),
      ],
      cwds: { 201: "/work/b" },
    });

    expect(groups).toEqual(
      new Map([
        [APP_ROOT, APP],
        [200, task("task-a", "session")],
        [201, task("task-a", "session")],
      ]),
    );
  });

  it("takes a process that reused the pid of a tree's member for a new process", () => {
    const groups = attribute({
      rows: [
        row(APP_ROOT),
        { ...row(200, APP_ROOT), startedAtSeconds: START + 60 },
      ],
      owned: [owned({ kind: "session", id: "session-a" }, [200])],
    });

    expect(groups.get(200)).toEqual(APP);
  });

  describe("a process of a container, on Linux", () => {
    it("is left to its container's measure when its cgroup names a running container", () => {
      const groups = attribute({
        rows: [row(900), row(901, 900)],
        cwds: { 900: "/work/a", 901: "/work/a" },
        cgroups: { 900: "c-web", 901: "c-web" },
        containers: [container("c-web")],
      });

      expect(groups.size).toBe(0);
    });

    it("is measured as a process when its container is no longer running", () => {
      const groups = attribute({
        rows: [row(900)],
        cwds: { 900: "/work/a" },
        cgroups: { 900: "c-gone" },
        containers: [container("c-web")],
      });

      expect(groups.get(900)).toEqual(task("task-a", "other"));
    });

    it("stays with the session that started it, which an owner names before any cgroup", () => {
      const groups = attribute({
        rows: [row(200)],
        owned: [owned({ kind: "session", id: "session-a" }, [200])],
        cgroups: { 200: "c-web" },
        containers: [container("c-web")],
      });

      expect(groups.get(200)).toEqual(task("task-a", "session"));
    });
  });

  describe("a container", () => {
    it("belongs to the task whose worktree holds its compose folder, one of its compose files or a bind mount", () => {
      const groups = containerGroups([
        container("c-dir", { composeWorkingDir: "/work/a" }),
        container("c-file", {
          composeWorkingDir: "/elsewhere",
          composeConfigFiles: ["/elsewhere/base.yml", "/work/b/compose.yml"],
        }),
        container("c-bind", { bindSources: ["/data", "/work/b/src"] }),
      ]);

      expect(groups).toEqual(
        new Map([
          ["c-dir", task("task-a", "container")],
          ["c-file", task("task-b", "container")],
          ["c-bind", task("task-b", "container")],
        ]),
      );
    });

    it("belongs to the task whose port range holds a port it publishes, and only inside the range", () => {
      const groups = containerGroups([
        container("c-first", { publicPorts: [4300] }),
        container("c-last", { publicPorts: [8080, 4309] }),
        container("c-after", { publicPorts: [4310] }),
        container("c-before", { publicPorts: [4299] }),
      ]);

      expect(groups).toEqual(
        new Map([
          ["c-first", task("task-a", "container")],
          ["c-last", task("task-a", "container")],
        ]),
      );
    });

    it("is not recorded when nothing ties it to a task, or its folder only starts like a worktree", () => {
      const groups = containerGroups([
        container("c-other", {
          composeWorkingDir: "/home/me/shop",
          bindSources: ["/work/abc"],
          publicPorts: [5432],
        }),
      ]);

      expect(groups.size).toBe(0);
    });

    it("goes to one task only when it matches two, its folders before its ports", () => {
      const groups = containerGroups([
        container("c-both", {
          composeWorkingDir: "/work/b",
          publicPorts: [4301],
        }),
      ]);

      expect(groups).toEqual(
        new Map([["c-both", task("task-b", "container")]]),
      );
    });
  });
});
