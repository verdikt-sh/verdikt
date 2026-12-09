import { Injectable } from "@nestjs/common";
import type {
  LoadFigures,
  LoadPart,
  LoadSubject,
} from "@repo/core/modules/load/domain/load.types";
import type { ServerService } from "@repo/core/modules/server/server.service";
import {
  LOAD_CHIP_LONGEST,
  LOAD_NAME_LONGEST,
  LOAD_NAMES_MOST,
  LOAD_OS_LONGEST,
} from "@repo/server-contract/load.contract";
import { z } from "zod";

const HOUR_MS = 3_600_000;

const LIST_SEPARATOR = ",";

const USER_IN_REMOTE = /^[^@/]+@/u;

const PATH_STARTS = ["/", "~", "."];

const DRIVE_LETTER = /^[a-z](?:[:/]|$)/iu;

const machineSchema = z.object({
  chip: z.string(),
  cores: z.number(),
  memoryBytes: z.number(),
  os: z.string(),
  osVersion: z.string(),
});

type LoadHourUpload = Parameters<
  ServerService["putLoadHours"]
>[0]["rows"][number];

type SentMachine = LoadHourUpload["machine"];

export interface HourToSend extends LoadFigures {
  hour: Date;
  subject: LoadSubject;
  subjectId: string;
  part: LoadPart;
  minutes: number;
}

export interface SentAnnotation {
  at: Date;
  taskId: string | null;
  kind: string;
  value: string;
}

export interface SentRepo {
  name: string;
  remote: string | null;
}

export interface LoadUploadInput {
  hours: readonly HourToSend[];
  annotations: readonly SentAnnotation[];
  repos: ReadonlyMap<string, SentRepo>;
  taskRepos: ReadonlyMap<string, string>;
  machine: SentMachine;
}

interface HourNotes {
  versions: string[];
  machine: SentMachine | null;
  byTask: Map<string, Map<string, string[]>>;
}

function distinct(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function nameToSend(name: string): string {
  return name.slice(0, LOAD_NAME_LONGEST);
}

function namesToSend(names: readonly string[]): string[] {
  return distinct(names.map(nameToSend)).slice(-LOAD_NAMES_MOST);
}

function remoteToSend(remote: string | null): string | null {
  if (
    remote === null ||
    PATH_STARTS.some((start) => remote.startsWith(start)) ||
    remote.includes("\\") ||
    DRIVE_LETTER.test(remote)
  ) {
    return null;
  }
  return nameToSend(remote.replace(USER_IN_REMOTE, ""));
}

function machineToSend(machine: SentMachine): SentMachine {
  return {
    ...machine,
    chip: machine.chip.slice(0, LOAD_CHIP_LONGEST),
    os: machine.os.slice(0, LOAD_OS_LONGEST),
    osVersion: machine.osVersion.slice(0, LOAD_OS_LONGEST),
  };
}

function machineOf(value: string): SentMachine | null {
  try {
    const parsed = machineSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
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
  public rowsOf(input: LoadUploadInput): LoadHourUpload[] {
    const notesByHour = new Map<number, HourNotes>();
    const loadedByHour = this.loadedByHour(input.hours);
    return input.hours.map((hour) => {
      const start = hour.hour.getTime();
      const notes =
        notesByHour.get(start) ?? this.notesOf(start, input.annotations);
      notesByHour.set(start, notes);
      return this.rowOf(hour, {
        notes,
        input,
        loaded: loadedByHour.get(start) ?? new Set(),
      });
    });
  }

  private loadedByHour(hours: readonly HourToSend[]): Map<number, Set<string>> {
    const loaded = new Map<number, Set<string>>();
    for (const hour of hours) {
      if (hour.subject === "task") {
        const start = hour.hour.getTime();
        loaded.set(start, (loaded.get(start) ?? new Set()).add(hour.subjectId));
      }
    }
    return loaded;
  }

  private notesOf(
    start: number,
    annotations: readonly SentAnnotation[],
  ): HourNotes {
    const end = start + HOUR_MS;
    const before = new Map<string, SentAnnotation>();
    const during: SentAnnotation[] = [];
    let machine: SentMachine | null = null;
    for (const annotation of annotations.toSorted(
      (a, b) => a.at.getTime() - b.at.getTime(),
    )) {
      const at = annotation.at.getTime();
      if (at >= end) {
        continue;
      }
      if (annotation.kind === "machine") {
        machine = machineOf(annotation.value) ?? machine;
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
    hour: HourToSend,
    {
      notes,
      input,
      loaded,
    }: { notes: HourNotes; input: LoadUploadInput; loaded: Set<string> },
  ): LoadHourUpload {
    const tasks = this.tasksOf(hour, { taskRepos: input.taskRepos, loaded });
    const repoId =
      hour.subject === "repo"
        ? hour.subjectId
        : hour.subject === "task"
          ? (input.taskRepos.get(hour.subjectId) ?? null)
          : null;
    const repo = repoId === null ? null : (input.repos.get(repoId) ?? null);
    const of = (kind: string): string[] =>
      namesToSend(
        tasks.flatMap((task) => notes.byTask.get(task)?.get(kind) ?? []),
      );
    return {
      hour: hour.hour.toISOString(),
      subject: hour.subject,
      subjectKey: hour.subjectId,
      part: hour.part,
      repoName: repo === null ? null : nameToSend(repo.name),
      repoRemote: remoteToSend(repo?.remote ?? null),
      taskId: hour.subject === "task" ? hour.subjectId : null,
      minutes: hour.minutes,
      cpuMedian: hour.cpuMedian,
      cpuPeak: hour.cpuPeak,
      memoryMedian: hour.memoryMedian,
      memoryPeak: hour.memoryPeak,
      versions: namesToSend(notes.versions),
      commits: of("commit"),
      skills: of("skill"),
      flows: of("flow"),
      machine: machineToSend(notes.machine ?? input.machine),
    };
  }

  private tasksOf(
    hour: HourToSend,
    {
      taskRepos,
      loaded,
    }: { taskRepos: ReadonlyMap<string, string>; loaded: Set<string> },
  ): string[] {
    if (hour.subject === "task") {
      return [hour.subjectId];
    }
    if (hour.subject === "repo") {
      return [...taskRepos]
        .filter(([task, repo]) => repo === hour.subjectId && loaded.has(task))
        .map(([task]) => task)
        .toSorted();
    }
    return [];
  }
}
