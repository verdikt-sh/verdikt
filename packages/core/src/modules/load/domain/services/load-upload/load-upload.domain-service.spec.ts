import { AnnotationAggregate } from "@repo/core/modules/load/domain/annotation/annotation.aggregate";
import { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";
import {
  LoadUploadDomainService,
  type LoadUploadInput,
} from "@repo/core/modules/load/domain/services/load-upload/load-upload.domain-service";
import { describe, expect, it } from "vitest";

const HOUR = new Date("2026-12-07T11:00:00.000Z");
const BEFORE = new Date("2026-12-07T09:30:00.000Z");
const DURING = new Date("2026-12-07T11:20:00.000Z");
const AFTER = new Date("2026-12-07T12:10:00.000Z");
const TASK = "0195f0c4-5b7a-7000-8000-0000000000a1";
const OTHER_TASK = "0195f0c4-5b7a-7000-8000-0000000000a2";
const REPO = "0195f0c4-5b7a-7000-8000-0000000000b1";

const MACHINE = {
  chip: "Apple M3",
  cores: 8,
  memoryBytes: 17_179_869_184,
  os: "darwin",
  osVersion: "24.1.0",
};

const FIGURES = {
  minutes: 60,
  cpuMedian: 12.5,
  cpuPeak: 80,
  memoryMedian: 600_000_000,
  memoryPeak: 700_000_000,
};

const LIMITS = {
  nameLongest: 500,
  namesMost: 100,
  chipLongest: 200,
  osLongest: 100,
};

function hourOf({
  subject = "task",
  subjectId = TASK,
  part = "script",
}: {
  subject?: string;
  subjectId?: string;
  part?: string;
}): RollUpAggregate {
  return RollUpAggregate.make({
    hour: HOUR,
    group: { subject, subjectId, part },
    figures: FIGURES,
  });
}

let notes = 0;

function note(
  at: Date,
  {
    kind,
    value,
    taskId = null,
  }: {
    kind: "version" | "commit" | "script" | "skill" | "flow" | "turn";
    value: string;
    taskId?: string | null;
  },
): AnnotationAggregate {
  notes += 1;
  return AnnotationAggregate.write({
    id: `note-${notes}`,
    at,
    taskId,
    kind,
    value,
  });
}

function commitNote(iso: string, value: string): AnnotationAggregate {
  return note(new Date(iso), { kind: "commit", value, taskId: TASK });
}

function machineNote(at: Date, machine: typeof MACHINE): AnnotationAggregate {
  notes += 1;
  return AnnotationAggregate.writeMachine({ id: `note-${notes}`, at, machine });
}

const REPOS = new Map([
  [REPO, { name: "shop", remote: "github.com/acme/shop" }],
]);

const TASK_REPOS = new Map([
  [TASK, REPO],
  [OTHER_TASK, REPO],
]);

describe("LoadUploadDomainService", () => {
  const upload = new LoadUploadDomainService();
  const rowsOf = (input: Omit<LoadUploadInput, "limits" | "namesUsage">) =>
    upload.rowsOf({ ...input, limits: LIMITS, namesUsage: true });

  it("makes a task's hour one row with its repo, the version and machine in effect, and what changed in its worktree that hour", () => {
    const rows = rowsOf({
      hours: [hourOf({})],
      annotations: [
        note(BEFORE, { kind: "version", value: "0.4.0" }),
        machineNote(BEFORE, MACHINE),
        note(BEFORE, {
          kind: "commit",
          value: "aaa111 feat/cart",
          taskId: TASK,
        }),
        note(DURING, { kind: "version", value: "0.5.0" }),
        note(DURING, {
          kind: "commit",
          value: "bbb222 feat/cart",
          taskId: TASK,
        }),
        note(DURING, {
          kind: "skill",
          value: "shared:review, shared:ship-it",
          taskId: TASK,
        }),
        note(DURING, { kind: "flow", value: "shared:ship", taskId: TASK }),
        note(DURING, {
          kind: "commit",
          value: "ccc333 main",
          taskId: OTHER_TASK,
        }),
        note(AFTER, { kind: "version", value: "0.6.0" }),
      ],
      repos: REPOS,
      taskRepos: TASK_REPOS,
      machine: { ...MACHINE, chip: "now" },
    });

    expect(rows).toEqual([
      {
        hour: "2026-12-07T11:00:00.000Z",
        subject: "task",
        subjectKey: TASK,
        part: "script",
        repoName: "shop",
        repoRemote: "github.com/acme/shop",
        taskId: TASK,
        ...FIGURES,
        versions: ["0.4.0", "0.5.0"],
        commits: ["aaa111", "bbb222"],
        skills: ["review", "ship-it"],
        flows: ["ship"],
        machine: MACHINE,
      },
    ]);
  });

  it("gives a repo's hour what changed in each of its tasks with load that hour, and Verdikt's hour only the version", () => {
    const rows = rowsOf({
      hours: [
        hourOf({ subject: "repo", subjectId: REPO, part: "all" }),
        hourOf({ subject: "app", subjectId: "", part: "all" }),
        hourOf({ subjectId: TASK, part: "session" }),
        hourOf({ subjectId: OTHER_TASK, part: "all" }),
        hourOf({ subjectId: OTHER_TASK, part: "script" }),
      ],
      annotations: [
        note(BEFORE, { kind: "version", value: "0.5.0" }),
        note(DURING, {
          kind: "commit",
          value: "bbb222 feat/cart",
          taskId: TASK,
        }),
        note(DURING, {
          kind: "commit",
          value: "ccc333 main",
          taskId: OTHER_TASK,
        }),
      ],
      repos: REPOS,
      taskRepos: TASK_REPOS,
      machine: MACHINE,
    });

    expect(rows).toEqual([
      expect.objectContaining({
        subject: "repo",
        subjectKey: REPO,
        repoName: "shop",
        repoRemote: "github.com/acme/shop",
        taskId: null,
        versions: ["0.5.0"],
        commits: ["bbb222", "ccc333"],
      }),
      expect.objectContaining({
        subject: "app",
        subjectKey: "",
        repoName: null,
        repoRemote: null,
        taskId: null,
        versions: ["0.5.0"],
        commits: [],
        skills: [],
        flows: [],
        machine: MACHINE,
      }),
      expect.objectContaining({ subject: "task", subjectKey: TASK }),
      expect.objectContaining({ subject: "task", subjectKey: OTHER_TASK }),
      expect.objectContaining({ subject: "task", subjectKey: OTHER_TASK }),
    ]);
  });

  it("sends a task's commit without its branch, whose name comes from the task", () => {
    const [row] = rowsOf({
      hours: [hourOf({})],
      annotations: [
        note(DURING, {
          kind: "commit",
          value: "bbb222 fix/customer-acme-invoice-leak",
          taskId: TASK,
        }),
        note(DURING, { kind: "commit", value: "ccc333", taskId: TASK }),
      ],
      repos: REPOS,
      taskRepos: TASK_REPOS,
      machine: MACHINE,
    });

    expect(row?.commits).toEqual(["bbb222", "ccc333"]);
    expect(JSON.stringify(row)).not.toContain("acme-invoice");
  });

  it("names only the last commit before the hour, whatever order the annotations come in, one made as it starts, and none made as it ends", () => {
    const annotations = [
      commitNote("2026-12-07T12:00:00.000Z", "eee555"),
      commitNote("2026-12-07T11:40:00.000Z", "ddd444"),
      commitNote("2026-12-07T11:00:00.000Z", "ccc333"),
      commitNote("2026-12-07T10:59:59.999Z", "bbb222"),
      commitNote("2026-12-07T09:00:00.000Z", "aaa111"),
    ];

    for (const given of [annotations, annotations.toReversed()]) {
      const [row] = rowsOf({
        hours: [hourOf({})],
        annotations: given,
        repos: REPOS,
        taskRepos: TASK_REPOS,
        machine: MACHINE,
      });

      expect(row?.commits).toEqual(["bbb222", "ccc333", "ddd444"]);
    }
  });

  it("names each flow of an hour, and the last machine written before it ended", () => {
    const [row] = rowsOf({
      hours: [hourOf({})],
      annotations: [
        machineNote(AFTER, { ...MACHINE, chip: "later" }),
        machineNote(DURING, { ...MACHINE, osVersion: "v".repeat(300) }),
        machineNote(BEFORE, { ...MACHINE, chip: "earlier" }),
        note(DURING, {
          kind: "flow",
          value: "shared:fix, shared:ship",
          taskId: TASK,
        }),
      ],
      repos: REPOS,
      taskRepos: TASK_REPOS,
      machine: { ...MACHINE, chip: "now" },
    });

    expect(row?.flows).toEqual(["fix", "ship"]);
    expect(row?.machine).toEqual({ ...MACHINE, osVersion: "v".repeat(100) });
  });

  it("leaves out of a repo's hour the tasks of the repo without load that hour", () => {
    const [row] = rowsOf({
      hours: [
        hourOf({ subject: "repo", subjectId: REPO, part: "all" }),
        hourOf({ subjectId: TASK, part: "all" }),
      ],
      annotations: [
        note(BEFORE, { kind: "commit", value: "aaa111", taskId: TASK }),
        note(BEFORE, { kind: "commit", value: "zzz999", taskId: OTHER_TASK }),
        note(DURING, {
          kind: "skill",
          value: "shared:idle",
          taskId: OTHER_TASK,
        }),
      ],
      repos: REPOS,
      taskRepos: TASK_REPOS,
      machine: MACHINE,
    });

    expect(row).toMatchObject({ commits: ["aaa111"], skills: [] });
  });

  it("keeps each list and name of a row within what the server accepts", () => {
    const tasks = Array.from(
      { length: 150 },
      (_, index) =>
        `0195f0c4-5b7a-7000-8000-${String(index).padStart(12, "0")}`,
    );
    const longName = "s".repeat(600);
    const rows = rowsOf({
      hours: [
        hourOf({ subject: "repo", subjectId: REPO, part: "all" }),
        ...tasks.map((task) => hourOf({ subjectId: task, part: "all" })),
      ],
      annotations: [
        ...tasks.map((task, index) =>
          note(DURING, { kind: "commit", value: `c${index}`, taskId: task }),
        ),
        note(DURING, {
          kind: "skill",
          value: `shared:${longName}`,
          taskId: tasks[0] ?? "",
        }),
      ],
      repos: new Map([[REPO, { name: "r".repeat(600), remote: null }]]),
      taskRepos: new Map(tasks.map((task) => [task, REPO])),
      machine: { ...MACHINE, chip: "c".repeat(300), os: "o".repeat(300) },
    });

    const [repoRow] = rows;
    expect(repoRow?.commits).toHaveLength(100);
    expect(repoRow?.skills).toEqual(["s".repeat(500)]);
    expect(repoRow?.repoName).toHaveLength(500);
    expect(repoRow?.machine).toMatchObject({
      chip: "c".repeat(200),
      os: "o".repeat(100),
    });
  });

  it("never names a personal skill or flow, nor one written before each said whose it is", () => {
    const [row] = rowsOf({
      hours: [hourOf({})],
      annotations: [
        note(DURING, {
          kind: "skill",
          value: "personal:diary, written-before, shared:review",
          taskId: TASK,
        }),
        note(DURING, { kind: "flow", value: "personal:mine", taskId: TASK }),
      ],
      repos: REPOS,
      taskRepos: TASK_REPOS,
      machine: MACHINE,
    });

    expect(row).toMatchObject({ skills: ["review"], flows: [] });
  });

  it("sends each skill and flow name trimmed, never an empty one", () => {
    const [row] = rowsOf({
      hours: [hourOf({})],
      annotations: [
        note(DURING, {
          kind: "skill",
          value: "shared:review, , shared:, shared:ship-it ",
          taskId: TASK,
        }),
      ],
      repos: REPOS,
      taskRepos: TASK_REPOS,
      machine: MACHINE,
    });

    expect(row?.skills).toEqual(["review", "ship-it"]);
  });

  it("sends a repo's remote without the user in it, and no remote that is a path of the disk", () => {
    const rows = rowsOf({
      hours: [
        hourOf({ subject: "repo", subjectId: REPO, part: "all" }),
        hourOf({ subject: "repo", subjectId: "local", part: "all" }),
        hourOf({ subject: "repo", subjectId: "windows", part: "all" }),
        hourOf({ subject: "repo", subjectId: "drive", part: "all" }),
        hourOf({ subject: "repo", subjectId: "scoped", part: "all" }),
      ],
      annotations: [],
      repos: new Map([
        [REPO, { name: "shop", remote: "deploy@github.com/acme/shop" }],
        ["local", { name: "notes", remote: "/Users/someone/notes.git" }],
        ["windows", { name: "win", remote: "c/\\Users\\me\\repo" }],
        ["drive", { name: "drive", remote: "d/projects/repo" }],
        ["scoped", { name: "ui", remote: "git.acme.dev/web@next/ui" }],
      ]),
      taskRepos: new Map(),
      machine: MACHINE,
    });

    expect(rows.map((row) => [row.repoName, row.repoRemote])).toEqual([
      ["shop", "github.com/acme/shop"],
      ["notes", null],
      ["win", null],
      ["drive", null],
      ["ui", "git.acme.dev/web@next/ui"],
    ]);
  });

  it("sends the hour of a task or repo it no longer knows without a repo", () => {
    const [row] = rowsOf({
      hours: [hourOf({ subjectId: "gone" })],
      annotations: [],
      repos: REPOS,
      taskRepos: TASK_REPOS,
      machine: MACHINE,
    });

    expect(row).toMatchObject({
      taskId: "gone",
      repoName: null,
      repoRemote: null,
    });
  });
});
