import { Injectable } from "@nestjs/common";
import type { AnnotationAggregate } from "@repo/core/modules/load/domain/annotation/annotation.aggregate";
import { HOUR_MS } from "@repo/core/modules/load/domain/load.catalog";
import type { LoadMachine } from "@repo/core/modules/load/domain/load.types";
import type { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";

const LIST_SEPARATOR = ",";

const USER_IN_REMOTE = /^[^@/]+@/u;

const PATH_STARTS = ["/", "~", "."];

const DRIVE_LETTER = /^[a-z](?:[:/]|$)/iu;

export interface SharedLoadHour {
  hour: string;
  subject: string;
  subjectKey: string;
  part: string;
  repoName: string | null;
  repoRemote: string | null;
  taskId: string | null;
  cpuMedian: number;
  cpuPeak: number;
  memoryMedian: number;
  memoryPeak: number;
  minutes: number;
  versions: string[];
  commits: string[];
  skills: string[];
  flows: string[];
  machine: LoadMachine;
}

export interface LoadUploadLimits {
  nameLongest: number;
  namesMost: number;
  chipLongest: number;
  osLongest: number;
}

export interface SentRepo {
  name: string;
  remote: string | null;
}

export interface LoadUploadInput {
  hours: readonly RollUpAggregate[];
  annotations: readonly AnnotationAggregate[];
  repos: ReadonlyMap<string, SentRepo>;
  taskRepos: ReadonlyMap<string, string>;
  machine: LoadMachine;
  limits: LoadUploadLimits;
}

export interface LoadShareScope {
  hours: readonly RollUpAggregate[];
  space: string;
  spaceOf: ReadonlyMap<string, string | null>;
}

interface HourNotes {
  versions: string[];
  machine: LoadMachine | null;
  byTask: Map<string, Map<string, string[]>>;
}

function distinct(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function nameToSend(name: string, limits: LoadUploadLimits): string {
  return name.slice(0, limits.nameLongest);
}

function namesToSend(
  names: readonly string[],
  limits: LoadUploadLimits,
): string[] {
  return distinct(names.map((name) => nameToSend(name, limits))).slice(
    -limits.namesMost,
  );
}

function remoteToSend(
  remote: string | null,
  limits: LoadUploadLimits,
): string | null {
  if (
    remote === null ||
    PATH_STARTS.some((start) => remote.startsWith(start)) ||
    remote.includes("\\") ||
    DRIVE_LETTER.test(remote)
  ) {
    return null;
  }
  return nameToSend(remote.replace(USER_IN_REMOTE, ""), limits);
}

function machineToSend(
  machine: LoadMachine,
  limits: LoadUploadLimits,
): LoadMachine {
  return {
    ...machine,
    chip: machine.chip.slice(0, limits.chipLongest),
    os: machine.os.slice(0, limits.osLongest),
    osVersion: machine.osVersion.slice(0, limits.osLongest),
  };
}

function valuesOf(kind: string, value: string): string[] {
  if (kind === "commit") {
    return value.split(" ", 1);
  }
  return kind === "skill" || kind === "flow"
    ? value
        .split(LIST_SEPARATOR)
        .map((name) => name.trim())
        .filter((name) => name !== "")
    : [value];
}

@Injectable()
export class LoadUploadDomainService {
  public sharedWith({
    hours,
    space,
    spaceOf,
  }: LoadShareScope): RollUpAggregate[] {
    return hours.filter(({ group }) =>
      group.subject === "task"
        ? spaceOf.get(group.subjectId) === space
        : group.subject === "app",
    );
  }

  public rowsOf(input: LoadUploadInput): SharedLoadHour[] {
    const notesByHour = new Map<number, HourNotes>();
    return input.hours.map((hour) => {
      const start = hour.hour.getTime();
      const notes =
        notesByHour.get(start) ?? this.notesOf(start, input.annotations);
      notesByHour.set(start, notes);
      return this.rowOf(hour, { notes, input });
    });
  }

  private notesOf(
    start: number,
    annotations: readonly AnnotationAggregate[],
  ): HourNotes {
    const end = start + HOUR_MS;
    const before = new Map<string, AnnotationAggregate>();
    const during: AnnotationAggregate[] = [];
    let machine: LoadMachine | null = null;
    for (const annotation of annotations.toSorted(
      (a, b) => a.at.getTime() - b.at.getTime(),
    )) {
      const at = annotation.at.getTime();
      if (at >= end) {
        continue;
      }
      if (annotation.kind === "machine") {
        machine = annotation.machine ?? machine;
      } else if (at < start) {
        before.set(`${annotation.taskId ?? ""}/${annotation.kind}`, annotation);
      } else {
        during.push(annotation);
      }
    }
    const inEffect = [...before.values(), ...during].toSorted(
      (a, b) => a.at.getTime() - b.at.getTime(),
    );
    const byTask = new Map<string, Map<string, string[]>>();
    const versions: string[] = [];
    for (const annotation of inEffect) {
      if (annotation.kind === "version") {
        versions.push(annotation.value);
      } else if (annotation.taskId !== null) {
        const kinds =
          byTask.get(annotation.taskId) ?? new Map<string, string[]>();
        kinds.set(annotation.kind, [
          ...(kinds.get(annotation.kind) ?? []),
          ...valuesOf(annotation.kind, annotation.value),
        ]);
        byTask.set(annotation.taskId, kinds);
      }
    }
    return { versions: distinct(versions), machine, byTask };
  }

  private rowOf(
    rollUp: RollUpAggregate,
    { notes, input }: { notes: HourNotes; input: LoadUploadInput },
  ): SharedLoadHour {
    const { group, figures } = rollUp;
    const { limits } = input;
    const tasks = group.subject === "task" ? [group.subjectId] : [];
    const repoId =
      group.subject === "task"
        ? (input.taskRepos.get(group.subjectId) ?? null)
        : null;
    const repo = repoId === null ? null : (input.repos.get(repoId) ?? null);
    const of = (kind: string): string[] =>
      namesToSend(
        tasks.flatMap((task) => notes.byTask.get(task)?.get(kind) ?? []),
        limits,
      );
    return {
      hour: rollUp.hour.toISOString(),
      subject: group.subject,
      subjectKey: group.subjectId,
      part: group.part,
      repoName: repo === null ? null : nameToSend(repo.name, limits),
      repoRemote: remoteToSend(repo?.remote ?? null, limits),
      taskId: group.subject === "task" ? group.subjectId : null,
      minutes: figures.minutes,
      cpuMedian: figures.cpuMedian,
      cpuPeak: figures.cpuPeak,
      memoryMedian: figures.memoryMedian,
      memoryPeak: figures.memoryPeak,
      versions: namesToSend(notes.versions, limits),
      commits: of("commit"),
      skills: of("skill"),
      flows: of("flow"),
      machine: machineToSend(notes.machine ?? input.machine, limits),
    };
  }
}
