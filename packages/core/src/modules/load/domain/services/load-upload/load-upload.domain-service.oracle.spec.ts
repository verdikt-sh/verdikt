import { AnnotationAggregate } from "@repo/core/modules/load/domain/annotation/annotation.aggregate";
import type { LoadMachine } from "@repo/core/modules/load/domain/load.types";
import { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";
import {
  LoadUploadDomainService,
  type LoadUploadInput,
  type SentRepo,
  type SharedLoadHour,
} from "@repo/core/modules/load/domain/services/load-upload/load-upload.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type TaskKind = "commit" | "flow" | "script" | "skill";

type Note =
  | { kind: "machine" | "version"; taskId: null; value: string }
  | { kind: TaskKind; taskId: string; value: string };

type Action = Note & { minute: number };

interface Start {
  remote: string | null;
  sentRemote: string | null;
  areBothLoaded: boolean;
}

interface History extends Start {
  actions: readonly Action[];
}

interface Counted {
  hour: number;
  subject: "app" | "repo" | "task";
  subjectId: string;
}

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const HOURS = [2, 3];
const MINUTES = [30, 90, 120, 150, 180, 240];
const REPO = "repo";
const TASKS = ["task-a", "task-b"];
const ELSEWHERE = "task-elsewhere";
const SHARED_WITH = "org-shared";
const FIGURES = {
  minutes: 60,
  cpuMedian: 12.5,
  cpuPeak: 80,
  memoryMedian: 600,
  memoryPeak: 700,
};
const LIMITS = {
  nameLongest: 500,
  namesMost: 100,
  chipLongest: 200,
  osLongest: 100,
};

const NOTES: Note[] = [
  { kind: "version", taskId: null, value: "0.7.0" },
  { kind: "version", taskId: null, value: "0.8.0" },
  { kind: "machine", taskId: null, value: "M3" },
  { kind: "machine", taskId: null, value: "M4" },
  ...TASKS.flatMap((taskId): Note[] => [
    { kind: "commit", taskId, value: "c1 ada/secret-task" },
    { kind: "commit", taskId, value: "c2 ada/secret-task" },
    { kind: "skill", taskId, value: "review, ship" },
    { kind: "skill", taskId, value: "" },
    { kind: "flow", taskId, value: "audit, ship" },
    { kind: "script", taskId, value: "dev 0a1b" },
  ]),
];

const EVERY_ACTION: Action[] = MINUTES.flatMap((minute) =>
  NOTES.map((note) => ({ ...note, minute })),
);

const REMOTES: Readonly<Record<string, string | null>> = {
  "github.com/acme/shop": "github.com/acme/shop",
  "deploy@github.com/acme/shop": "github.com/acme/shop",
  "git.acme.dev/web@next/ui": "git.acme.dev/web@next/ui",
  "/srv/git/shop": null,
  "~/shop": null,
  "../shop": null,
  "d/projects/shop": null,
  "c:/shop": null,
  "files\\shop": null,
};

const STARTS: Start[] = [
  { remote: null, sentRemote: null, areBothLoaded: true },
  ...Object.entries(REMOTES).map(([remote, sentRemote], index) => ({
    remote,
    sentRemote,
    areBothLoaded: index % 2 === 0,
  })),
];

function machineOf(chip: string): LoadMachine {
  return {
    chip,
    cores: 8,
    memoryBytes: 1024,
    os: "darwin",
    osVersion: "24.1.0",
  };
}

const NOW = machineOf("the machine now");

function isSameLine(one: Action, other: Action): boolean {
  return one.kind === other.kind && one.taskId === other.taskId;
}

function admitted(history: History): History {
  return {
    ...history,
    actions: history.actions.filter(
      (action, index) =>
        !history.actions
          .slice(0, index)
          .some(
            (earlier) =>
              isSameLine(action, earlier) && action.minute === earlier.minute,
          ),
    ),
  };
}

function countedOf({ areBothLoaded }: Start): Counted[] {
  return HOURS.flatMap((hour): Counted[] => [
    { hour, subject: "app", subjectId: "" },
    { hour, subject: "repo", subjectId: REPO },
    { hour, subject: "task", subjectId: "task-a" },
    ...(areBothLoaded || hour === HOURS[0]
      ? [{ hour, subject: "task" as const, subjectId: "task-b" }]
      : []),
    { hour, subject: "task", subjectId: ELSEWHERE },
  ]);
}

function isSent({ subject, subjectId }: Counted): boolean {
  return subject === "app" || (subject === "task" && TASKS.includes(subjectId));
}

function inEffect(
  { actions }: History,
  {
    hour,
    kind,
    taskId,
  }: { hour: number; kind: Note["kind"]; taskId: string | null },
): string[] {
  const start = hour * HOUR_MINUTES;
  const line = actions
    .filter((action) => action.kind === kind && action.taskId === taskId)
    .filter(({ minute }) => minute < start + HOUR_MINUTES)
    .toSorted((one, other) => one.minute - other.minute);
  const during = line.filter(({ minute }) => minute >= start);
  const before = line.filter(({ minute }) => minute < start).slice(-1);
  return [...before, ...during].map(({ value }) => value);
}

function listed(values: readonly string[]): string[] {
  return [...new Set(values)].toSorted();
}

function rowOf(history: History, counted: Counted): object {
  const { hour, subject, subjectId } = counted;
  const of = (kind: TaskKind): string[] =>
    subject === "task"
      ? inEffect(history, { hour, kind, taskId: subjectId })
      : [];
  const names = (values: readonly string[]): string[] =>
    listed(
      values
        .flatMap((value) => value.split(", "))
        .filter((name) => name !== ""),
    );
  const chip = inEffect(history, { hour, kind: "machine", taskId: null }).at(
    -1,
  );
  return {
    hour: new Date(hour * HOUR_MINUTES * MINUTE_MS).toISOString(),
    subject,
    subjectKey: subjectId,
    part: "all",
    taskId: subject === "task" ? subjectId : null,
    repoName: subject === "app" ? null : "shop",
    repoRemote: subject === "app" ? null : history.sentRemote,
    ...FIGURES,
    versions: listed(
      inEffect(history, { hour, kind: "version", taskId: null }),
    ),
    commits: listed(of("commit").map((value) => value.slice(0, 2))),
    skills: names(of("skill")),
    flows: names(of("flow")),
    machine: chip === undefined ? NOW : machineOf(chip),
  };
}

function model(history: History): Observation[] {
  return countedOf(history)
    .filter(isSent)
    .map((counted) => ({
      checkpoint: "row",
      value: rowOf(history, counted),
    }));
}

function annotationOf(action: Action, index: number): AnnotationAggregate {
  const at = new Date(action.minute * MINUTE_MS);
  const id = `note-${String(index)}`;
  return action.kind === "machine"
    ? AnnotationAggregate.writeMachine({
        id,
        at,
        machine: machineOf(action.value),
      })
    : AnnotationAggregate.write({
        id,
        at,
        taskId: action.taskId,
        kind: action.kind,
        value: action.value,
      });
}

function inputOf(history: History): LoadUploadInput {
  return {
    hours: countedOf(history).map(({ hour, subject, subjectId }) =>
      RollUpAggregate.make({
        hour: new Date(hour * HOUR_MINUTES * MINUTE_MS),
        group: { subject, subjectId, part: "all" },
        figures: FIGURES,
      }),
    ),
    annotations: history.actions.map((action, index) =>
      annotationOf(action, index),
    ),
    repos: new Map<string, SentRepo>([
      [REPO, { name: "shop", remote: history.remote }],
      ["other", { name: "other", remote: null }],
    ]),
    taskRepos: new Map([
      ...TASKS.map((task) => [task, REPO] as const),
      [ELSEWHERE, "other"] as const,
    ]),
    machine: NOW,
    limits: LIMITS,
  };
}

type Changed = (input: LoadUploadInput) => LoadUploadInput;

function inOrder(row: SharedLoadHour): SharedLoadHour {
  return {
    ...row,
    versions: row.versions.toSorted(),
    commits: row.commits.toSorted(),
    skills: row.skills.toSorted(),
    flows: row.flows.toSorted(),
  };
}

function driverWith(changed: Changed): Driver<History> {
  const service = new LoadUploadDomainService();
  const spaceOf = new Map([
    ...TASKS.map((task) => [task, SHARED_WITH] as const),
    [ELSEWHERE, "org-other"] as const,
  ]);
  return (history, observe) => {
    const input = changed(inputOf(history));
    const hours = service.sharedWith({
      hours: input.hours,
      space: SHARED_WITH,
      spaceOf,
    });
    for (const row of service.rowsOf({ ...input, hours })) {
      observe("row", inOrder(row));
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "load upload rows",
  owns: [
    "packages/core/src/modules/load/domain/services/load-upload/load-upload.domain-service.ts",
  ],
  laws: [
    {
      id: "an-hour-with-what-explains-it",
      statement:
        "a row is sent for Verdikt itself and for each task of the organisation shared with, never for a repo nor for a task of another space, and holds its hour's figures with the versions, the machine and, for a task, the commits, skills and flows in effect during it: the last one before it and each one within it",
      authority:
        'ADR-0339, which replaces the repo rows of ADR-0171: "The device sends Verdikt itself and the organisation\'s own tasks, and never a repo", "a device sends no repo row, only Verdikt itself and the tasks of the organisation it shares with"; ADR-0171: "the commits (the hash alone, never the branch, whose name comes from the task), skills and flows of that hour", "no path, no argument and no account"; docs/load-history.md: "the last `machine` annotation before the hour ended, or the machine now", "no remote that is a path of the disk", "none for Verdikt itself"; load-upload.spec "names only the last commit before the hour, whatever order the annotations come in, one made as it starts, and none made as it ends"',
    },
  ],
  limits:
    "Two annotations of one kind and task are never at the same instant. The order of the names in a list and what the contract's limits cut are left to the spec: no source says which name comes first.",
  checkpoints: { row: "an-hour-with-what-explains-it" },
  histories: fc
    .record({
      start: fc.constantFrom(...STARTS),
      actions: fc.array(fc.constantFrom(...EVERY_ACTION), { maxLength: 12 }),
    })
    .map(({ start, actions }) => admitted({ ...start, actions })),
  constructed: {
    "every annotation": admitted({
      remote: "deploy@github.com/acme/shop",
      sentRemote: "github.com/acme/shop",
      areBothLoaded: false,
      actions: EVERY_ACTION.toReversed(),
    }),
    ...Object.fromEntries(
      STARTS.map((start) => [
        `the remote ${String(start.remote)}`,
        { ...start, actions: [] },
      ]),
    ),
  },
  model,
  driver: driverWith((input) => input),
  reach: {
    states: ["nothing in effect", "from before", "within", "both"],
    classify: (history) =>
      HOURS.map((hour) => {
        const start = hour * HOUR_MINUTES;
        const isBefore = history.actions.some(({ minute }) => minute < start);
        const isWithin = history.actions.some(
          ({ minute }) => minute >= start && minute < start + HOUR_MINUTES,
        );
        if (isBefore) return isWithin ? "both" : "from before";
        return isWithin ? "within" : "nothing in effect";
      }),
  },
  calibrations: [
    {
      name: "annotations read from the start of the hour alone",
      laws: ["an-hour-with-what-explains-it"],
      driver: driverWith((input) => ({
        ...input,
        annotations: input.annotations.filter(
          ({ at }) => at.getTime() >= HOUR_MINUTES * MINUTE_MS * 2,
        ),
      })),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, Start, Action>(ORACLE, {
  starts: Object.fromEntries(
    STARTS.slice(0, 3).map((start) => [JSON.stringify(start), start]),
  ),
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [JSON.stringify(action), action]),
  ),
  history: ({ start, actions }) => ({ ...start, actions }),
  admissible: ({ start, actions }) =>
    admitted({ ...start, actions }).actions.length === actions.length,
  state: null,
});
