import type {
  LoadContainer,
  LoadGroupKey,
} from "@repo/core/modules/load/domain/load.types";
import {
  type LoadContext,
  LoadGroupDomainService,
  type LoadOwnedProcesses,
  type LoadProcessRow,
} from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import { describe, expect, it } from "vitest";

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
  lanes: [],
  appRootPid: APP_ROOT,
};

const APP: LoadGroupKey = { subject: "app", subjectId: "", part: "all" };

function task(taskId: string, part: LoadGroupKey["part"]): LoadGroupKey {
  return { subject: "task", subjectId: taskId, part };
}

function row(pid: number, ppid = 1): LoadProcessRow {
  return { pid, ppid, startedAtSeconds: START };
}

function owned(
  owner: LoadOwnedProcesses["owner"],
  pids: number[],
): LoadOwnedProcesses {
  return {
    owner,
    members: pids.map((pid) => ({ pid, startedAtSeconds: START })),
  };
}

function attribute(input: {
  rows: LoadProcessRow[];
  owned?: LoadOwnedProcesses[];
  cwds?: Record<number, string>;
  cgroups?: Record<number, string>;
  containers?: LoadContainer[];
  tasks?: LoadContext["tasks"];
  lanes?: LoadContext["lanes"];
}): Map<number, LoadGroupKey> {
  const cwds = input.cwds ?? {};
  const cgroups = input.cgroups ?? {};
  return new LoadGroupDomainService().attribute({
    snapshot: { rows: input.rows, owned: input.owned ?? [] },
    context: {
      ...CONTEXT,
      tasks: input.tasks ?? CONTEXT.tasks,
      lanes: input.lanes ?? CONTEXT.lanes,
    },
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

  it("leaves out a member of a tree that ended since, and still counts the others", () => {
    const groups = attribute({
      rows: [row(200)],
      owned: [owned({ kind: "session", id: "session-a" }, [199, 200])],
    });

    expect(groups).toEqual(new Map([[200, task("task-a", "session")]]));
  });

  it("does not record the script of a task that is no longer on", () => {
    const groups = attribute({
      rows: [row(300)],
      owned: [owned({ kind: "worktree", id: "task-gone" }, [300])],
      cwds: { 300: "/work/a" },
    });

    expect(groups).toEqual(new Map());
  });

  it.each([
    ["terminal", { kind: "terminal", id: "terminal-1" }],
    ["git call", { kind: "git", id: "git-1" }],
  ] as const)(
    "counts a process of both a session's tree and a %s's for the session, whichever is listed first",
    (_, other) => {
      const session = owned({ kind: "session", id: "session-a" }, [200]);

      for (const trees of [
        [session, owned(other, [200])],
        [owned(other, [200]), session],
      ]) {
        expect(attribute({ rows: [row(200)], owned: trees })).toEqual(
          new Map([[200, task("task-a", "session")]]),
        );
      }
    },
  );

  it("counts a process of both a terminal's tree and a git call's by where it works, whichever is listed first", () => {
    const terminal = owned({ kind: "terminal", id: "terminal-1" }, [200]);
    const git = owned({ kind: "git", id: "git-1" }, [200]);

    for (const trees of [
      [terminal, git],
      [git, terminal],
    ]) {
      expect(
        attribute({ rows: [row(200)], owned: trees, cwds: { 200: "/work/a" } }),
      ).toEqual(new Map([[200, task("task-a", "other")]]));
    }
  });

  it("gives a process to the task of the innermost worktree it works in, whichever task comes first", () => {
    const [outer] = CONTEXT.tasks;
    if (outer === undefined) {
      throw new Error("the context has no task");
    }
    const inner = {
      ...outer,
      taskId: "task-inner",
      worktreePath: "/work/a/.worktrees/inner",
    };

    for (const tasks of [
      [outer, inner],
      [inner, outer],
    ]) {
      expect(
        attribute({
          rows: [row(400), row(401)],
          cwds: { 400: "/work/a/.worktrees/inner/src", 401: "/work/a/src" },
          tasks,
        }),
      ).toEqual(
        new Map([
          [400, task("task-inner", "other")],
          [401, task("task-a", "other")],
        ]),
      );
    }
  });

  it("does not record processes whose parents go round in a circle, as the system's first one, its own parent", () => {
    expect(attribute({ rows: [row(0, 0), row(2, 3), row(3, 2)] })).toEqual(
      new Map(),
    );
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

  it("gives a process of a lane worktree to the task the lane belongs to", () => {
    const groups = attribute({
      rows: [row(200, APP_ROOT), row(APP_ROOT)],
      owned: [owned({ kind: "lane-worktree", id: "lane-api" }, [200])],
      cwds: { 200: "/work/a.lanes/0190a3c2/parts-api/web" },
      lanes: [
        {
          taskId: "task-a",
          worktreePath: "/work/a.lanes/0190a3c2/parts-api",
          ports: { base: 4320, size: 10 },
        },
      ],
    });

    expect(groups.get(200)).toEqual(task("task-a", "other"));
  });
});
